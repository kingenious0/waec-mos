# WAEC MOS V1:1 Field Officer Operations — Final Fix & Delivery Report

**Date:** Sat Nov 28 2026<br>
**Branch:** `main`<br>
**Application commits:** `8655cd6`, `ec695ca`, `f647496` (unslop design pass)<br>
**Production:** `https://waec-mos-prd.vercel.app`<br>
**Status:** Shipped after full TypeScript, test, build, APK and HTTP verification.

---

## 1. Plan delivered

The source-of-truth plan (`C:\Users\kinge\.opencode\plan\waec-mos-field-ops-v1.md`) is now marked shipped:

1. **P0 — Schema:** 16 regions/districts, `field_groups`, `daily_school_assignments`, `arrival_events`, monitored papers and status rules.
2. **P1 — Curated timetable:** only monitored papers drive duty windows.
3. **P2 — Planning and rotation:** group leader sets each officer’s school per day; officers see the group-assigned school.
4. **P3 — Arrival engine:** dwell/accuracy detection, confirm tap, departure, offline queue, dual device/server timestamps, honest labels.
5. **P4 — HQ alerting:** exceptions-only alerts, SOS escalation, arrivals feed, planned-vs-actual and impossible-movement flags.
6. **P5 — Exception proof photo:** rare on-request watermarked photo, fulfilled-request linkage, hardening and tests.
7. **Phase 2 — APK/PWA:** Android Capacitor wrapper with foreground location service; iPhone remains web/PWA.
8. **Location fix:** native plugin registered before the Capacitor bridge; permission requested through `@capacitor/geolocation`; denied permission and phone-Location-off are separate recovery states.
9. **Admin group workflow:** admins create groups, choose region and leader, add/remove officers, assign each officer to an individual school for any day, or assign all at once.
10. **Confirmation fix:** a completed check-in confirms today’s arrival, so HQ never reports an officer who signed in as “unconfirmed”.

---

## 2. What was built and solved

### 2.1 Admin group → region → school workflow

**Root cause:** officers carried human group names (`"Group 1"`), but the duty engine needed the canonical `fieldGroups.id`. Two regions can both use “Group 1”; name-only lookups could give one region another region’s school plan.

**Fix:**

- Added DB-backed admin APIs:
  - `GET/POST/PATCH/DELETE /api/field/groups`
  - `POST /api/field/groups/members`
  - `POST /api/field/groups/assignments`
- Added `lib/field/group-assignment.ts` with `chooseGroupId()`, `officerBelongsToGroup()`, `filterGroupOfficers()` and date normalisation.
- Added `lib/field/groups.ts` with `loadOfficerGroup()` / `resolveGroupId()` so duty and day-plan routes resolve `fieldGroups.id` from the officer’s name **plus posting region**.
- Added `components/admin/groups/FieldGroupsPanel.tsx` with:
  - create/rename/delete group;
  - link group to region;
  - choose group leader;
  - add/remove officers;
  - date picker;
  - assign one officer or the whole group to a school;
  - clear an assignment.
- Wired **Field groups** into desktop sidebar, mobile bottom navigation, desktop/mobile top-bar titles, search routing and the admin tab renderer.
- Region tie-breakers now apply to member sync, leader promotion, rename, assignment lookup and panel officer options.

### 2.2 Duty and day-plan consumption

- `app/api/field/duty/route.ts` prefers today’s group assignment, then the officer’s own plan, then deployment.
- `app/api/field/plan/route.ts` persists `groupId` when a leader sets a teammate’s school, so the next read uses the canonical group id rather than a text name.
- Same-named groups in different regions no longer share officers or daily plans.

### 2.3 Check-in confirmation

**Root cause:** a GPS arrival could exist without `confirmedAt`; HQ showed “unconfirmed” even after the officer tapped check-in.

**Fix:**

- `POST /api/field/checkin` now confirms today’s open ARRIVAL row, or inserts a confirmed ARRIVAL row if no auto-detection reached the server.
- `lib/field/exceptions.ts` adds `isTodayCheckIn()` and `confirmedArrivalMs()`.
- `/api/fleet` uses today’s `ON_SITE` check-in as confirmation for counts and exceptions, and emits an effective `confirmedAt`.
- Map, desktop drawer and mobile sheet use `officerArrivalConfirmed()`; a signed-in officer reads **“Arrived 08:02 · confirmed”**, never “unconfirmed” or “app opened”.
- Genuine no-check-in cases now read plainly as **“Arrived 07:50 — not signed in”**.

### 2.4 Photo evidence fulfilment and admin visibility

**Root cause:** `photoRequests.evidenceId` exists, but HQ’s viewer could show a newer unrelated upload or no photo.

**Fix:**

- Added `lib/field/evidence-link.ts`:
  - `selectFulfillmentEvidenceId()` pins a fulfilled request to its stored evidence id;
  - a pending request may be answered only by a later photo from the same officer;
  - `evidencePhotoUrl()` streams the exact bytes.
- `/api/field/evidence?officerId=...&evidenceId=...&latest=1` now honours the pinned id.
- `/api/field/photo-request?officerId=...` scopes HQ reads to one officer.
- Added `use-officer-photo-proof.ts` and used it in both `OfficerTelematicsDrawer` and `MobileOfficerSheet`.
- Desktop shows thumbnail, watermark, time, enlarge and download; mobile full sheet shows thumbnail and “Open full photo”.
- Empty states say “No photo proof yet — appears after the officer takes one at the school”.

### 2.5 Android APK freshness

The first rebuild produced a byte-identical wrapper because all rules live on the server and production URL. That is why the desktop copy still looked like yesterday’s file. The native version is now bumped:

- `versionCode 2`
- `versionName "1.0.1"`

The freshly signed APK is now placed at both old and new filenames with today’s timestamp.

---

## 3. HCI and Google’s 10 usability principles

| Google principle | How it was applied in this delivery |
|---|---|
| 1. Visibility of system status | Today’s date, region, group, leader, assigned school and request status are visible; map pins show confirmed / not signed in / SOS / stale GPS states. |
| 2. Match between system and real world | “Field groups”, “region”, “school”, “centre”, “leader”, “I’m here”, “not signed in” match WAEC field language. No internal `groupId` jargon in the UI. |
| 3. User control and freedom | Admins can clear an assignment, change leader, add/remove officers, choose any date, and retry location. Officers can choose their own fallback school only when HQ has not planned one. |
| 4. Consistency and standards | Same primary `#3b57f0`, 12–16 px radii, 44–48 px targets, “centre” spelling, GMT times and status vocabulary across web, APK and PWA. |
| 5. Error prevention | Region tie-breaking prevents cross-region group theft; school choice is restricted to the group’s region; only fixed proof reasons are accepted; check-in validates distance server-side. |
| 6. Recognition rather than recall | Dropdowns show officer names/staff IDs, regions and schools; the group panel shows the current plan beside the picker; no IDs to type. |
| 7. Flexibility and efficiency of use | “Assign all” handles a whole team in one action; bulk member management; one-tap retry / settings recovery on GPS failures; shared search across admin screens. |
| 8. Aesthetic, minimalist design | Dark command surface with restrained colour: green for confirmed, amber for attention, red for SOS; one primary action per card; no decorative clutter on duty screens. |
| 9. Help users recognise, diagnose and recover from errors | Separate “permission denied” and “phone Location off” states; “not signed in” instead of vague “unconfirmed”; “No photo proof yet” with the expected next step. |
| 10. Help and documentation | `docs/PHASE-2-APK.md`, this report and the source-of-truth plan record root causes, workflow and verification. |

---

## 4. UX/UI improvements in this pass

- **Admin:** new “Field groups” tab on desktop and mobile; seven-item mobile bar is horizontally scrollable with 76 px minimum touch targets, so no control is crushed.
- **Plain language:** “Arrived — not signed in” replaces “unconfirmed” and “app opened”; confirmed check-ins read as confirmed.
- **Photo proof:** exact-request photo now appears in both desktop and mobile officer details, with watermark/time receipt and a safe empty state.
- **Region safety:** leader and officer picker options are filtered by the group’s region; same-name groups cannot borrow each other’s members.
- **Mobile inspector:** full sheet now includes a photo-proof card alongside telemetry, centre correction and recent activity; content remains scrollable.
- **No fake data:** every group, member, region, school, duty, arrival and photo shown comes from the database/API.

---

## 5. Verification — error-free gates

Run immediately before push:

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | Clean, no errors |
| `npm test` | **65/65 passed** (5 test files) |
| `npm run build` | **Compiled successfully**, 46 static pages, TypeScript finished clean (47 → 46 after the fake `/demo` route was removed) |
| `npx cap sync android` | Succeeded; 1 Capacitor plugin (`@capacitor/geolocation`) |
| `gradlew assembleRelease --no-daemon` | **BUILD SUCCESSFUL** |
| `apksigner verify --verbose --print-certs` | **v2 signature valid**, 1 signer |
| `aapt dump permissions` | No `ACCESS_BACKGROUND_LOCATION` |
| Production HTTP checks | See deployment section below |

Build note: Next.js 16 emits a non-blocking deprecation notice for the `middleware` file convention (`proxy` is the new name). It does not affect compilation, routes or runtime.

### APK artifact

- **Native version:** `1.0.1` (`versionCode 2`)
- **SHA-256:** `93C41FBF21BBD8A38FEE1B31BE420C469BFB96BA75E5212CC874C66DABAE274E`
- **Signer certificate SHA-256:** `7E0F132B3665D946C0D41AF1579B514D9B055DE51FFEFBCB8B1A88253D754A92`
- **Files:**
  - `artifacts\waec-field-v1.0.1.apk`
  - `artifacts\waec-field-v1.0.0.apk`
  - `C:\Users\kinge\Desktop\WAEC-Field-v1.0.1.apk`
  - `C:\Users\kinge\Desktop\WAEC-Field-v1.0.0.apk`
- All copies carry today’s timestamp; install the `1.0.1` file to get an Android update rather than a same-version reinstall.

---

## 6. Deployment and honest limits

- `main` deploys to `https://waec-mos-prd.vercel.app`.
- Production verification is **HTTP-only**, as required; no browser automation was used for sign-in.
- Live HTTP results after deployment propagation:
  - `200`: `/`, `/login`, `/manifest.webmanifest`, `/icon.png`, `/apple-icon.png`
  - `307`: `/admin`, `/field` for unauthenticated users (redirect to sign-in)
  - `401`: `/api/auth/me`, `/api/field/duty`, `/api/field/photo-request`, `/api/field/evidence`, `GET /api/field/groups`
  - `405`: `GET /api/field/groups/assignments`, `GET /api/field/groups/members` — POST-only routes exist and reject the wrong method
  - During the first minutes after push the new group routes returned `404`; after Vercel finished propagating `8655cd6` they returned the expected `401`/`405`. This is recorded honestly rather than hidden.
- Public routes and protected-API unauthenticated behaviour are checked by status code. A full authenticated click-through is limited by production auth state:
  - officer PIN hash/pepper mismatch on the test account;
  - admin HTTP login returned `403`;
  these are test-account/environment issues, not application gate failures.
- Known dependency advisories remain on `drizzle-orm`, `zod` and `xlsx`; no exploit path was found in the delivered workflows. Rotate `DATABASE_URL` and `AUTH_PEPPER` if the repository was ever public.

### Post-unslop push (`f647496`)

HTTP-only recheck after pushing the design pass:

- `200`: `/`, `/login`, `/signup`, `/request-access`, `/forgot-password`, `/change-password`, `/manifest.webmanifest`, `/icon.png`, `/apple-icon.png`
- `307`: `/choose-pin`, `/admin`, `/field`, `/profile` — protected routes redirect unauthenticated users to sign-in; this is expected.
- `401`: `/api/auth/me`, `/api/field/duty`, `/api/field/photo-request`, `/api/field/evidence`, `/api/field/groups`, `/api/fleet`, `/api/incidents`, `/api/officers`, `/api/operations`
- `405`: `GET /api/field/groups/assignments`, `GET /api/field/groups/members` — POST-only routes exist and reject the wrong method.
- `/demo` returned a stale `200` edge-cache `HIT` immediately after push, but a cache-busted request returned `404`; the route is deleted in the deployed build and contains no fake-data markers. This is recorded rather than hidden.
- Production `/login` HTML was checked over HTTP: zero decorative slop tokens. Local served HTML was checked on all six public auth routes: `200`, zero decorative slop tokens.

---

## 7. Unslop design pass

The interface was audited with the `unslop` skill and moved to one deliberate direction: **an examination-morning centre gate** — exact, institutional, calm under pressure. Colour is reserved for real state: `#3b57f0` for the single primary action, green for confirmed arrival, amber for attention, red for SOS. Richness appears only where it earns attention (centre perimeter check and the one primary action); the verified-at-centre dot is the quiet signature.

### Removed

- Fake `/demo` route, fake personnel, fake statistics, fake live state and unused slop components (`app-1`, `login-page`, command header, institutional showcase scaffold).
- Auth glass/gradient exception, decorative blobs, pulsing dots, glow shadows, uppercase micro-label tracking, glass blur and 9–11 px microcopy.
- Background blur and gradient remnants in the field, admin, profile and SOS surfaces; 3xl radii and 36 px touch targets normalised to 12–16 px radii and 44 px targets.

### Rebuilt / cleaned

- **Auth shell:** login, signup, request access, forgot password, choose PIN, change password and landing route now share one solid surface system with plain Ghanaian/WAEC copy and real form states.
- **National operations showcase:** replaced invented numbers with product facts; it is a proof-of-work panel, not a fake dashboard.
- **PIN input:** tokenised shared classes, retained paste/backspace/autocomplete behaviour; letter spacing remains only on actual PIN/OTP digit fields where it aids legibility.
- **Field:** section labels, confirmation notice, SOS banner, schedule, arrival confirmation and bottom navigation use sentence case, static state dots, larger targets and solid surfaces.
- **Admin:** incidents, officer cards, safety centre, fleet map labels, modals and toasts use solid tokens, readable 12 px minimum copy and 44 px actions; no DB-backed behaviour changed.
- **Profile / shared:** solid profile header, quiet avatar/badge, static active state, simplified SOS hold button, and quieter venue/status/timeline/paper components.

### Evidence

- `artifacts/design-evidence/waec-login-before.png` → `artifacts/design-evidence/waec-login-after.png`
- `artifacts/design-evidence/waec-signup-before.png` → `artifacts/design-evidence/waec-signup-after.png`
- Both pairs were captured at 1440 × 900. Pixel sampling shows deliberate layout replacement rather than a cosmetic token tweak: login changed ~82% of sampled pixels and signup ~15%, driven by removing the fake glass/fake-data shell and tightening the real form.
- Served HTML was checked over HTTP on all six public auth routes: `200`, zero decorative slop tokens, and `/demo` now returns `404`.

---

## 8. Field-report fixes (admin, post-launch)

Two problems reported from live use of `waec-mos-prd.vercel.app` were traced to the code and fixed without touching any database rule.

### 8.1 The SOS alarm toggle no longer floats over the live map

The arm/silence pill used to be absolutely positioned on the map canvas (`right-3 top-[108px]` on mobile, bottom-right on desktop), where it sat among the map controls and read as an unexplained overlay.

- It now lives in the **admin chrome**, next to the alerts bell: a labelled control in `AdminTopNav` (text label from 1280 px up, icon with tooltip below that) and an icon control in `MobileTopBar` for phones.
- Behaviour is unchanged and still explicit: one gesture arms or silences the tone, the choice persists in `waec-sos-alarm`, and the toast still spells out what happened ("SOS alarm on. You will hear a loud tone when an officer calls for help.").
- Because the control is global chrome rather than a map overlay, it is reachable from every admin tab, not only the map, and it can never overlap a map control again.
- The mobile top bar title/badge area now clips instead of overlapping the buttons on narrow phones.

### 8.2 Group saves now show their result instead of only a toast

The field-groups screen did save to the database — the green "School saved for this officer." toast and the `Saved` badge were both real — but the change was easy to miss: the button gave no busy feedback, the dropdown kept the local pick even if the write had failed, and nothing marked which card changed.

- **Busy state:** `Save` → `Saving…` and `Assign all` → `Assigning…` with a spinner while the request is in flight; every button in the panel stays disabled until the refresh finishes.
- **Card flash:** after any successful create, edit, member change, school assign or clear, the affected group card is outlined in the confirmed-green token for 2.6 s and scrolled into view if it was off screen — the eye lands on the change.
- **Server truth drives the row:** on success the local selection (`centerByRow`, `bulkCenterByGroup`) is cleared, so the dropdown shows what the database actually holds. If a write ever failed, the row would visibly revert instead of pretending it saved.
- **At-a-glance count:** each card now shows `n/m with a school` for the selected date, turning green only when every officer in the group has one.
- **Honest toasts:** validation messages such as "Choose a school first." and "Enter a group name and choose its region." were rendering as green successes; the admin feedback classifier now treats blocked actions as errors, so a green toast always means the database changed.

Create and edit forms still close only on a confirmed server response, and `runMutation` now returns that response so closing, flashing and refreshing can never happen on a failed write.

### Gates after these fixes

- `npx tsc --noEmit` — clean
- `npm test` — 65/65 passing
- `npm run build` — successful; built chunks contain the new top-bar control and the `n/m with a school` counter, and no longer contain the old `top-[108px]` map overlay

### Temporary: admin SMS code step switched off

HQ sign-in currently stops at **identifier + password**. The 6-digit SMS second step is bypassed by a single flagged constant, `TEMPORARY_SMS_CODE_OFF`, at the top of `lib/auth/admin-2fa.ts` — there is no SMS provider configured on this deployment, so the code could never arrive and the super-admin account was locked out of its own dashboard.

- Still enforced: password verification, per-account/IP lockout, active-status check, session issuance and the full `ADMIN_LOGIN` audit trail.
- Not enforced for now: the second factor.
- **To restore:** set `TEMPORARY_SMS_CODE_OFF` to `false` (or delete the flag and its `if` line), then push. The settings toggle and `/api/auth/verify-sms` are untouched and resume working immediately.

### 8.3 Field groups school-assignment panel: honest row states

The school-assignment panel now shows exactly what happened to each officer's school, using only database-backed groups, officers, regions and centres.

- **Five real row states:** `idle`, `dirty`, `saving`, `saved`, `error`. Save is disabled until the chosen school differs from the saved school. A click sets `Saving…` with a spinner, disables the controls and blocks a second request. Success turns the row read-only with a check, the school name and **Change**; failure keeps the chosen school and shows “Couldn't save. Check your connection.” with **Try again** and no green toast.
- **Close and focus rules:** after a save the panel closes when every officer has a school; otherwise it stays open and focuses the next officer. Closing returns focus to the opener, and Esc/close on a dirty row asks “Leave without saving?” before discarding the edit. Day changes use the same guard.
- **Undo:** the toast reads “School set for <officer> · Undo”, stays for 6 seconds, and writes the previous school back through the assignments API (or removes a first school). Removing a school and removing an officer from the group also offer Undo; the removal dialog names the officer.
- **Plain language and access:** **Clear** is now **Remove school**; the officer removal control is labelled **Remove from group**; the crown has a “Leader” tooltip; icon buttons have `aria-label`; date labels read “Today, 29 Nov” / “Tomorrow, 30 Nov” / “Mon, 1 Dec” with Today, Tomorrow and date-picker controls; disabled Add officer / Assign all show “Choose an officer first” / “Choose a school first”; `aria-live` announces “School saved for <officer>”; spinners and scrolling respect `prefers-reduced-motion`.
- **One refresh signal:** successful database changes call `announceDataChanged()`. The dashboard/fleet map and timetable deployments refetch from the database, so the group card, live map and officer plan cannot disagree after a save or Undo.
- **Header alarm is unmistakable:** both desktop and mobile controls now read **Alarm sound off** / **Alarm sound on**; one tap toggles it. The muted state is never an unexplained icon alone.

`DESIGN.md` still requires semantic tokens and shadcn primitives only. This request was explicitly a behaviour pass with no redesign, so the existing inline hex values, arbitrary Tailwind sizing and hand-rolled controls in this older panel were left in place rather than silently restyled. Tokenising and migrating the panel to `components/ui/*` remains a separate design task.

Tests added in `tests/school-assignment-ui.test.ts` and `tests/field-groups-panel.test.tsx`: save-disabled-until-changed, one request on double click, close-when-complete, stay-open-and-focus-next, failure-keeps-data, Undo-restores-through-API, dirty-close guard, keyboard-only open/Escape/focus restoration, plus reducer, sync and Ghana date-label rules. Vitest now runs `.test.tsx` with jsdom.

Evidence: `artifacts/school-assignment-evidence/01-idle.png`, `02-dirty.png`, `03-saving.png`, `04-saved.png`, `05-error.png`, captured from the running production build against real WAEC database records; the test assignment used for the saved/saving evidence was removed again through **Remove school** before the browser was closed.

Gates after this pass: `npx tsc --noEmit` clean, `npm test` **84/84 passing** (7 files), `npm run build` successful. Production verification remains HTTP-only; visual proof is the local screenshot set above.

### 8.4 Centre now travels from the Groups panel to every screen

Assigning a school in the Field groups panel updated the group card, but the officer list still showed **No centre** and the officer's own profile still showed an old static centre — the writes and the reads were looking at different tables.

- **One resolver:** new `lib/field/officer-centre.ts` answers "which centre is this officer at today?" with a fixed order — the officer's own daily plan (`daily_school_assignments`), else the group's plan for that day, else the deployment (that-day override, then series anchor), else the legacy check-in row. The pure rule (`pickOfficerCentre`) is exported so tests can pin it down without a database; `resolveOfficerCentreMap` batches the directory, `resolveOfficerVenue` adds coordinates and the geofence radius.
- **Reads through the resolver:** `/api/officers` (admin officer badges and filters), `/api/auth/me` and the officer branch of `/api/auth/login` (the session every screen renders), `/api/fleet` (map marker venue and planned school), `/api/field/checkin` (geofence radius and the centre written to the shift row) and `/api/field/telemetry` (outside-geofence alert wording and audit line). `/api/field/duty` already read plan-first and was aligned so the officer's own row beats the group's row.
- **Profile modal is honest:** the centre picker was dead UI — `/api/profile` never persisted `assignedCenterCode`, so it looked editable and did nothing. It is now a read-only **Centre for today** block fed from today's duty venue (falling back to the session, which now resolves through the same helper), with the plain line "Command sets your school — it appears here as soon as HQ assigns it." Admin passes the officer's current centre instead of the full centre list; only fields the API actually accepts are sent on save.
- **Nothing invented:** when the database genuinely has no plan, deployment or check-in for an officer, the resolver returns `null` and the screens show their honest "No centre assigned for today yet" / "No Venue Assigned" states instead of an older value.

`DESIGN.md` conflict: none — the new block reuses the modal's existing rounded-2xl/rounded-xl card pattern, 12–16 px radii, 44–48 px targets and the `#3b57f0` action colour already used by Save Changes; no redesign was attempted.

Tests added in `tests/officer-centre.test.ts`: today's own plan beats group plan, deployment and legacy check-in; group plan only when the officer has no row of their own; deployment beats legacy; check-in is last; `null` when the database knows nothing.

Production verification was HTTP-only: 22 checks against `https://waec-mos-prd.vercel.app` — 8 public pages, unauthenticated APIs blocked (401), CSRF Origin check (403), officer login, `/api/auth/me`, `/api/field/duty` venue matching the session centre, admin login, `/api/officers`, `/api/fleet`, `/api/field/groups` — all passing, with officer session, duty venue, admin list and fleet all reporting **Kumasi Wesley Girls' Senior High School (10103)** from the database. The in-app browser was used only to capture the required visual proof: `artifacts/officer-centre-evidence/01-admin-officers-centre.png` (admin **Officers** tab showing both officers with that centre instead of "No centre") and `artifacts/officer-centre-evidence/02-officer-profile-centre.png` (the officer's **Officer Profile** modal showing "Centre for today — Kumasi Wesley Girls' Senior High School (10103)"). Both accounts were signed out afterwards.

Gates before push: `npx tsc --noEmit` clean, `npm test` **89/89 passing** (8 files), `npm run build` successful. Commit `1b5d272`.

---

## 9. Final statement

The system now covers the full WAEC field loop: HQ creates groups and links them to regions; leaders assign each officer to a school per day; the APK/PWA streams location into one shared arrival engine; check-in confirms presence; HQ sees only real exceptions; and a rare proof request resolves to the exact watermarked photo. The unslop pass removes fake and decorative UI without altering DB-backed operations. All light wrapper code is in the APK — rules are not duplicated — and every delivered gate passed before push.

---

## Export dropdown positioning fix � da05adc

- Root cause: export menu used `bottom-full` (opened upward) and was clipped/hidden under the sticky top bar on Exam Centres.
- Fix: menu now uses `top-full z-50` (opens downward below the Export button) on mobile + desktop; per-card ? menu left opening upward. Added outside-click close via `[data-export-menu]` mousedown handler.
- Evidence (production https://waec-mos-prd.vercel.app, authenticated admin): menu rect y=115 vs button bottom=109 (6px gap); screenshot `export-dropdown-fixed4.png` shows JSON/TXT/PDF options fully visible below the button; outside click closes (0 open menus after click at 400,300).
- Gates: `npx tsc --noEmit` clean, `npm test` 89/89, `npm run build` green. Pushed `da05adc` to main.


---

## Search bar fix + map Region Switcher � 8b012c3

- Search (AdminTopNav): box widened w-64 -> w-64/xl:w-80 (320px at 1280px), right padding pr-11 so typed text/placeholder no longer slide under the / badge (placeholder clipped before). The / badge shortcut is now real: pressing / outside a text field focuses + selects the search; Escape blurs; a clear (x) button appears while a query is present.
- Region pill (FleetMap): ' Regional Hub' template removed everywhere; clean labels via lib/region-name.ts (Ashanti / Ashanti Region / Ashanti Region Regional Hub all display as 'Ashanti Region', never doubled). Pill is now an interactive dropdown (ChevronDown): 'All Regions' + every region in examination_centers sorted by centre count, counts on each row; selecting a region filters centre pins, fleet officers, arrivals summary and exceptions, then fitBounds to that region; 'All Regions' resets and zooms out to Ghana bounds. REGIONAL_COORD/SUPERVISOR sessions are locked to their region (no chevron, switching disabled, clean label). Default pill: 'All Regions � 243 centres'.
- Evidence (production, authenticated admin): dropdown rows All Regions 243 / Ashanti Region 133 / Bono Region 52 / Central Region 40 / Bono East Region 13 / Western Region 3 / Oti Region 2; selecting Bono Region panned to Sunyani cluster and scoped day pill to '0 of 0 arrived'; All Regions restored country view; search '/' focus test focused:true, placeholderClipped:false (scrollWidth==clientWidth), typed query showed Clear button and cleared to ''. Screenshots: region-switcher-open2.png, region-bono-selected.png, region-all-reset.png, search-fixed.png.
- Gates: tsc clean; npm test 94/94 (9 files, +5 region-name tests; one earlier full run flaked on parallel-load timeouts, isolated + rerun green); build green. Pushed 8b012c3 to main.


---

## Field groups: compact cards + slide-over drawer � 39f7087

- Cards (FieldGroupsPanel): grid md:2/xl:3 compact summaries only � name, clean region badge (formatRegionLabel, e.g. 'Ashanti Region'), edit/delete, officer count, leader with Crown, progress pill (amber '0/2 assigned', emerald when complete), full-width 'Manage Team & Schools' CTA; card click (outside its controls) also opens the drawer. Permanently expanded officer lists, add-officer selector and school pickers removed from cards. Auto-open of first incomplete group removed.
- Drawer: right slide-over (role=dialog, aria-modal) with x Close (Close {group}), Escape (existing panel effect), backdrop click-to-close � all via closePanel, which only pauses to confirm when a row has unsaved edits; incomplete/empty groups close instantly. Tab 1 'Officers & Leader': member list (Make leader/Remove), Add officer selector. Tab 2 'Daily School Assignment': bulk 'Assign the whole group to one school' + per-officer OfficerSchoolRow (Save/Try again/Undo kept) + new 'Save all changes' (sequential save of dirty rows, disabled until dirty, partial-failure honest). Tab choice persists across reopen.
- Guide banner: shown only while loading-free with zero groups, otherwise behind 'How groups work' toggle in the header.
- Tests: field-groups-panel suite updated to drawer flow (open via CTA, schools tab) + 3 new tests (compact card has no officer/school controls before opening; banner hidden behind toggle when groups exist; empty-group drawer closes with no confirm). 11/11 panel, 97/97 full, tsc clean, build green.
- Production evidence (admin login): grid screenshot shows Group 1 compact card (Ashanti Region, 2 officers, crown leader, amber 0/2 assigned, CTA) with guide hidden and How-groups-work toggle present; drawer Tab 1 screenshot (members + Make leader/Remove + Add officer); Tab 2 screenshot (bulk assign, 2 school rows, Save all changes disabled-until-dirty); Escape and backdrop clicks both closed the drawer (open:false after each). Screenshots: groups-compact-grid.png, group-drawer-officers.png, group-drawer-schools.png. Pushed 39f7087 to main.


---

## Stealth Developer Control Plane (/sys-console) � 0d96700 + dfddb6f + 3999ca8 + 9f3a20b

Adapted to the actual stack (Drizzle/Postgres on Neon + custom auth; no Supabase):
- Schema (scripts/migrate_sys_console.js, ran on prod): user.is_system_owner (owner = usr-admin-hq/admin@waec.org), system_telemetry, app_feature_flags seeded with the 9 specified flags, system_config_state v1, publish_feature_flags(actor,is_owner) RPC. protect_system_owner trigger verified live: UPDATE status and DELETE on the owner row both raise 'Operation denied: Protected system account'. Trigger allows only non-sensitive updates (e.g. lastLoginAt) unless the transaction sets app.is_system_owner=true; owner password change runs in a Pool transaction declaring it (verified pattern). App-layer guards in /api/officers PUT/PATCH/DELETE mirror the trigger. RLS note: app connects as owner, so SELECT/DELETE/publish are enforced by requireSystemOwner at the API layer instead.
- Stealth filtering: isSystemOwner=false in /api/fleet, /api/officers list, /api/field/groups officers, /api/field/team; owner actors excluded from incidents audit feed + notifications feed; owner ADMIN_LOGIN/PASSWORD_ROTATED audit writes skipped; owner telemetry dropped client-side (after /me detection) and server-side.
- Login routing: Admin tab unchanged (2 tabs, no hints). completeAdminLogin returns isSystemOwner+redirectTo; login page routes owner -> /sys-console, admin -> /admin, non-admin on Admin tab -> sign-out + 'Unauthorized: Admin access required.' Middleware protects /sys-console (anon -> /login 307); server page notFound()s any authenticated non-owner (officer session verified HTTP 404).
- Telemetry: lib/telemetry.ts (bounded payloads, sendBeacon) + SystemTelemetry (route page_views, window error/unhandledrejection, failed /api fetch wrapper excluding telemetry+me), app/error.tsx + app/global-error.tsx, server recordTelemetry for failed officer/admin logins, GPS-denied and SOS-trigger actions in field page. POST /api/telemetry open intake 204; GET/DELETE owner-only.
- Flags: FeatureFlagProvider (live for WAEC users, preview on /sys-console + ?sys_mirror=1 owner iframes; 30s poll + focus refetch, fail-open defaults). Wired into AdminSidebar + MobileBottomNav (map/centres/groups), admin tab auto-leave guard, field SOS buttons (sos_alerts), MaintenanceBanner from maintenance_mode config message. Publish = RPC copy preview->live + version bump (atomic); Discard = preview:=live.
- Console UI: top bar Live Config v{n} + Unpublished drafts badge; 3-way switcher (Console / Mirror Admin / Mirror Officer iframes with floating 'Developer Preview - Return to Console' pill; middleware relaxes frame-ancestors to 'self' ONLY for ?sys_mirror=1, normal pages keep DENY). Tabs: Telemetry (KPI cards, traffic by route, filterable feed with expandable stacks, Clear Logs), Feature Control (grouped toggles, per-flag config JSON editor, Discard/Push with confirms + version toast), Access Guard (owner status, live Anti-Lockout Active check, password form via trigger-safe tx).
- Evidence (prod): anon /sys-console 307->login; officer session 404; owner Admin-tab login landed on /sys-console; stats endpoint returned real numbers after fix (pageLoads24h=8, traffic /login 4 / / 3 /field 1 � owner views absent); guard endpoint antiLockoutActive=true; publish round-trip daily_summary_reports draft(true)->publish v2->draft(false)->publish v3->live=false restored, hasDrafts=false; screenshots sys-console-telemetry.png, sys-console-features.png, sys-console-guard.png, sys-console-mirror-admin2.png, sys-console-mirror-officer.png. Gates: tsc clean, 103/103 tests (+6 flag/telemetry), build green.
- Found+fixed during verification: drizzle neon-http execute() returns {rows:[...]} not an array � stats/publish/guard initially parsed zeros; fixed via lib/execute-rows.ts (dfddb6f). Mirror iframe initially blocked by CSP frame-ancestors 'none' (3999ca8); field page bounced ADMIN mirror sessions (9f3a20b).


- Owner account split (follow-up): the is_system_owner flag was initially placed on the only command account (usr-admin-hq). Per owner request, a separate stealth account system.owner@waec.org (usr-system-owner, SUPER_ADMIN) was created (scripts/create_system_owner.js, legacy scrypt hash so it verifies regardless of AUTH_PEPPER), the flag moved in a trigger-safe transaction, and usr-admin-hq restored to a normal admin. Verified on prod: HQ login OK + /sys-console 404; owner login lands on /sys-console in browser; guard API confirms owner + antiLockoutActive=true. Owner password shown once at creation; rotate via console Guard tab or script --reset-password.


- Clear Logs safety (follow-up to accidental clear): the original Clear Logs hard-deleted telemetry rows, so already-cleared rows (Dec 11 test traffic) are unrecoverable � no archive existed and Neon PITR is not reachable via SQL. Fixed going forward: DELETE now archives rows into system_telemetry_archive (cleared_at/cleared_by stamped) and POST /api/sys-console/telemetry/restore moves them back; console Telemetry tab gained a 'Restore cleared logs (N)' button driven by stats.archivedCount; confirm copy updated to 'Archive all logs'. Verified live cycle: 4 rows archived -> feed 0/archived 4 -> restored 4 -> feed 4/archive 0 (80860bf). Password eye toggles (762db61) also verified in browser on all three Guard-tab fields.


- Console self-noise fix: the telemetry fetch wrapper was logging the console's own /api/sys-console/* 401s (after the 30-min idle session expiry) into its own error feed as anon rows. Wrapper now excludes /api/sys-console/* and /api/feature-flags (plus telemetry + auth/me); console loaders redirect to /login on 401 instead of polling a dead session. Cleaned 11 existing noise rows from system_telemetry (archive had none). Verified: feed query filter=api shows 0 sys-console rows; latest api errors are genuine 401 /api/auth/login attempts. (d35e550)


- Officer My Group roster + leader assignment (2ff2c67): TodaySchoolCard rebuilt as My Group roster (avatar+initials, gold Leader pill/crown, You pill, arrival status, school name + source tag Assigned by Group Leader/HQ Admin/Chosen by you, hairline rows). Leader-only Assign/Change on every row incl self + Assign all; members read-only with tap-to-call. Searchable SchoolPickerSheet (region-defaulted, show-all toggle, name/code search) saves via /api/field/plan (date-aware today..+7d, all=true bulk, source fixed leader for teammate assigns, assigner role/name returned). Team API gained ?date= + regionName + assigner info. Self-assign guardrail notice. Report button V1-locked (opacity-40, pointer-events-none, V2 badge) wired to malpractice_vault||daily_summary_reports flags � Push Changes to Live unlocks it. Header leader crown tag + avatar crown; avatar still opens profile sheet. FieldMap satellite toggle (Esri imagery, tile-layer swap). Sync via existing announceDataChanged bus (admin already subscribes) + 30s roster poll + assignment poll (no Supabase Realtime in this stack). Gates: tsc clean, 104/104 tests (+1 roster permissions/picker test), build green. Per instruction: NO browser verification this round � visual check left to owner.


- Field home rebuild (25e9317 + 85dd2b5): shell = 64px Today header (GPS chip good/searching/off, initials avatar, leader crown), scrolling middle, fixed 2-button dock (primary by status + Hold for SOS 1.5s with full-screen alertdialog overlay). Deleted: floating SOS, Report button + V2 (file deleted; IncidentReportSheet code kept, unused here), Take photo proof evidence dock + HQ photo banner from this screen, big My Group card (now slim My team row + sheet), VenueCard/StatusCard/PaperTiles/CheckInButton/TodaySchoolCard (files deleted), 'In danger...' sentence, detection note except web-enroute keep-open line. Hero states incl 'No school chosen yet'; school named once (Today card; map label hidden in compact card); compact 146px map with expand-to-fullscreen + satellite toggle. Duty fix: confirmed arrival counts as checked-in for plan-only officers (85dd2b5). Verified on localhost at 390px: screenshots field390-noschool/enroute/arrived/onduty/finding/sos-overlay (Temp). Forbidden strings grep-clean in app/field + components/field. Gates: tsc clean, 104/104, build green. Test officer plan/arrivals/session cleaned after capture.


- REVERT (9b1c53b): field officer home-screen rebuild (25e9317) and its follow-up (85dd2b5) reverted at owner request � previous design restored byte-identical (diff vs ce11441 empty for app/field, components/field, sos, tests). Kept only the duty API fix from 85dd2b5 (confirmed arrival counts as checked-in for plan-only officers), re-applied on the restored route. Gates: tsc clean, 104/104, build green. Localhost dev server serves restored UI at http://localhost:3000/field.


- Inspection system shipped (e5282a3): verbal dispatch, inspection_visits snapshots, live-photo check-in, paper matching w/ weekend rule, single-ADMIN lock (DB partial index + app guard), groups unified on group_id (3-4 enforced, transfer + move endpoints w/ movement audit), History & Audit tab (filter/export CSV/JSON/PDF + movement log), officer My History, cycle archive & reset in Admin Settings (+cycleType), centre drill-down Region->District->School, standalone technical institutes excluded (rule matched only J.A. Kufuor STEM Technical School in current data; all Senior High/Technical retained). Gates: tsc clean, 101/101 tests (12 files), build green. Prod smoke pending deployment confirmation.


- Inspection system prod verification (b7247c0 live): centres list 195 with J.A. Kufuor STEM Technical School excluded; POST inspection without photo -> 400; with photo -> 200 visit INSIDE 0m at Feyiase SHS (paper null, no active timetable today); officer own list scoped, meta 404 for officer, admin meta 200 (4 operations/16 regions), CSV export 200. Smoke visit+photo cleaned from DB after. NOTE: first two Vercel deployments errored on jspdf getNumberOfPages typing (HistoryPanel PDF export) � fixed via doc.internal.pages length (b7247c0).


- Follow-ups (63bd03d..d84ac2f): (1) Officer self school selector restored on own roster row (Change/Choose school -> SchoolPickerSheet -> plan POST self-only); leader rows read-only. (2) Team scope union canonical group_id + legacy group_name; Elliot+Lizabeth assigned to Ashanti Group 1 in DB (roster now 4). (3) Import JSON/Export buttons removed from normal admin (desktop+mobile); moved to /sys-console Centres Import & Export card (owner-only, BulkImportModal + centre-export). (4) Centres always alphabetical by name in filteredCenters (grouped view sorted region>district>name). (5) Settings layout: CycleResetSection moved inside SystemSettingsTab scroll flow (was squeezed side-by-side). (6) CRITICAL trigger fix: protect_system_owner returned NULL for non-owner DELETE/UPDATE rows (RETURN NEW with NEW=null on DELETE), silently skipping deletes/updates since Dec 11 � the root cause of 'officer delete didn't work'. Fixed to RETURN COALESCE(NEW,OLD), migration re-run; Kingenious officer (WAEC-ASH-183) and probe officer deleted + verified gone (9 officers remain, Elliot team = 4). Also incidents.assignedTo cleared on officer delete. Verified on prod API. Gates: tsc clean, 101/101, build green.


- Monitoring Boss account (a7c1c4f): new MONITORING_BOSS role (guard-classified admin), account monitoring.boss@waec.org / WAEC-HQ-002 created via scripts/create_monitoring_boss.js (scrypt hash, password shown once to owner). UI: Safety centre, Incidents, History & Audit and Settings hidden in sidebar + mobile nav for this role, direct tab state bounces to Live map; cycle-reset additionally requires exact ADMIN/SUPER_ADMIN (boss verified 403 on prod, /sys-console 404). Normal admin retains everything. Also fixed protect_system_owner RETURN bug (NULL on DELETE silently skipped non-owner deletes/updates � root cause of officer-delete failures; Kingenious WAEC-ASH-183 + probe officer deleted and verified gone). Import/Export moved admin->sys-console card; centres alphabetical always; Elliot assigned to Ashanti Group 1 (4 members verified via team API). Gates: tsc clean, 106/106 tests, build green; prod deployment Ready + boss API verified.

