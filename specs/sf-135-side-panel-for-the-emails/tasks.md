# Tasks: Side panel for the emails (SF-135)

## User Story 1 - Write an email without opening a box

- [x] T001 [US1] Test first (fails now): integration test `tests/integration/email-panel-pages.test.ts` — person, deal and organisation pages render the panel (`// NEW EMAIL`, From `ada@barnacle.ai`, To prefilled for person/deal and empty for organisation, `Write your email…`) with no `.overlay`, no [ WRITE EMAIL ] in the timeline heading, and the page's // DETAILS, // NEXT ACTIVITIES, // FILES, // TIMELINE still present; no panel for an archived record or with Gmail off (FR-001, FR-002, FR-011, US1 scenarios 1, 4, 5, edge case archived, US4 scenario 3) (tests/integration/email-panel-pages.test.ts)
- [x] T002 [US1] Test: `?email=new` / `reply-<id>` / `forward-<id>` render the panel unfolded and ready; a hidden record gives the usual not-found page; text of the address is never shown (FR-005, FR-013, old-address edge cases) (tests/integration/email-panel-pages.test.ts)
- [x] T003 [US1] Test: migration 0023 and `panel-pref.ts` — default open, set folded, read back, per user; `setEmailPanelFoldedAction` requires a signed-in user and a boolean; a folded user's pages render the strip and an `?email=` address renders it unfolded and stores open (FR-005, US1 scenario 7) (tests/integration/email-panel-pref.test.ts)
- [x] T004 [US1] Test (happy-dom): `EmailPanel` keeps subject and text when its props change after `router.refresh()`; after a `sent` answer it becomes a new empty email (To back to the first address, no attachments, new send key); ⇥ folds to a strip showing "// EMAIL" and unfolds (FR-005, FR-006, FR-009, US1 scenarios 3, 6, 7) (tests/unit/email-panel.test.tsx)
- [x] T005 [US1] Test: leave guard — with text typed, `beforeunload` is prevented and a click on a link to another path asks `compose_leave_confirm` (cancelled when refused); nothing when the form is empty; an in-page link (same path) never asks (FR-009, leaving edge case) (tests/unit/email-panel.test.tsx)
- [x] T006 [US1] Test: board drawer shows [ WRITE EMAIL ] linking to `/deals/<id>?email=new` (not for an archived deal), no email form on the board, and its reply buttons link to `/deals/<id>?email=reply-<id>` (FR-012, US1 scenario 8) (tests/integration/email-panel-pages.test.ts)
- [x] T007 [US1] Migration `migrations/0023_email_panel_pref.sql` and `src/server/emails/panel-pref.ts` (plan 1, 2) (migrations/0023_email_panel_pref.sql)
- [x] T008 [US1] Pure `src/server/emails/panel-rules.ts` (`isDirty`, `dockMode`) with a unit test (plan 3) (src/server/emails/panel-rules.ts)
- [x] T009 [US1] Messages for the panel (plan 4) (src/server/messages.ts)
- [x] T010 [US1] `setEmailPanelFoldedAction` (plan 5) (src/app/(app)/records/email-actions.ts)
- [x] T011 [US1] `EmailDock.tsx` server component, delete `EmailOverlay.tsx` (plan 6) (src/app/(app)/records/EmailDock.tsx)
- [x] T012 [US1] `EmailPanel.tsx` client shell: state kept, fold, adoption of `?email=`, discard confirm, leave guard (plan 7) (src/app/(app)/records/EmailPanel.tsx)
- [x] T013 [US1] Wrap the person, organisation and deal pages in `EmailDock`; `RecordTimeline` `writeEmail` prop; drawer link and board changes (plan 9, 11, 12) (src/app/(app)/people/[id]/page.tsx)
- [x] T014 [US1] CSS: docked panel, fold strip, ≥ 520 px at 1,440 px wide, narrow-window stacking, no dimmed layer (plan 13) (src/app/globals.css)

## User Story 2 - A form that looks like a mail program

- [x] T015 [US2] Test first (fails now): happy-dom render of `EmailForm` — heading "// NEW EMAIL", From, To with "Cc" and "Bcc" buttons, Subject, textarea hint "Write your email…", bottom bar [ SEND ] first then a paperclip button and "0 of 25 MB"; no bold/italic/list/link buttons; pressing "Cc" shows the Cc line focused and removes the Cc button, same for Bcc; a reply with Cc shows the Cc line at once (FR-003, US2 scenarios 1–3) (tests/unit/email-form.test.tsx)
- [x] T016 [US2] Test: chips on Enter, comma, semicolon, space and paste; CRM name on a chip; paperclip menu offers "From your computer" and, when the record has files, "From this deal/person/organisation" with the file list; a chosen file becomes a chip with its size above the bottom bar; computer upload progress; over 25 MB message and no send (FR-004, US2 scenarios 4, 5) (tests/unit/email-form.test.tsx)
- [x] T017 [US2] Port `tests/unit/email-box-refused.test.tsx` to `EmailForm` / `EmailPanel`: Gmail refusing at send time keeps the form and everything typed, the message shows above it and [ SEND ] is gone (US4 scenario 4) (tests/unit/email-box-refused.test.tsx)
- [x] T018 [US2] `EmailForm.tsx` (rebuilt from `EmailBox.tsx`, which is deleted) and its CSS (plan 8, 13) (src/app/(app)/records/EmailForm.tsx)
- [x] T019 [US2] Update `tests/integration/compose-pages.test.ts` and any other test that read the old box (`aria-label="New email"`, `// NEW EMAIL · <RECORD>`, [ CANCEL ], overlay) so SF-129's scenarios pass through the panel (SC-003) (tests/integration/compose-pages.test.ts)

## User Story 3 - Reply and forward in the same place

- [x] T020 [US3] Test first (fails now): `emails/[id]` page with Gmail working shows the panel with `panel_conversation_empty` and no form; `?email=reply-<id>` shows "// REPLY" with the quote; `forward-<id>` shows "// FORWARD" with attachment chips; a hidden conversation shows `email_not_found` and [ DISCARD ] gives the empty line (FR-007, US3 scenarios 1, 4, 5, edge case) (tests/integration/email-panel-reply.test.ts)
- [x] T021 [US3] Test (happy-dom): a new `ask` with an untouched form replaces it; with text typed shows "Discard the email you are writing?" — [ KEEP WRITING ] leaves the form, [ DISCARD ] fills the reply; form [ DISCARD ] returns to the new empty email (conversation page: to the line); a folded panel unfolds on a new ask; `router.replace(back)` drops `email=` (FR-005, FR-008, US3 scenarios 2, 3, 4) (tests/unit/email-panel.test.tsx)
- [x] T022 [US3] Test: a reply sent from the conversation page returns `sent`, the flash "Email sent to …" shows and the panel goes back to the line (US3 scenario 6) (tests/integration/email-panel-reply.test.ts)
- [x] T023 [US3] Wrap `emails/[id]/page.tsx` in `EmailDock` (`recordPage={false}`); reply buttons base unchanged (plan 9) (src/app/(app)/emails/[id]/page.tsx)

## User Story 4 - The form when Gmail does not work

- [x] T024 [US4] Test first (fails now): a user with no Gmail connection sees "Connect your Gmail in Settings to send email from the CRM." and [ GO TO SETTINGS ] and no form on a record page; needs-reconnect shows the reconnect text; Gmail off shows no panel and no `.withpanel` (FR-010, US4 scenarios 1–3) (tests/integration/email-panel-gmail-state.test.ts)
- [x] T025 [US4] Check `EmailDock`/`EmailPanel` handle each Gmail state (also on the conversation page through `connectionOf` / `gmailState`) and port `compose-gmail-state.test.ts` / `reply-gmail-state.test.ts` to the panel's output (src/app/(app)/records/EmailDock.tsx)
- [x] T026 [US4] Docs and cleanup: line in `docs/DECISIONS.md`, `AGENTS.md` file names, remove unused CSS and messages, `npm test && npm run typecheck` (docs/DECISIONS.md)

## Fix round 1 - The page at the left of the panel stays readable

- [ ] T027 [US1] Test first (fails now): read `src/app/globals.css` and check that `.withpanel > .pagecol` has `container-type: inline-size` (container `pagecol`), that an `@container pagecol (max-width: 899px)` rule sets `.recordcols { grid-template-columns: 1fr }`, that the old `@media (max-width: 1279px)` `.withpanel .recordcols` rule is gone, that `.withpanel > .pagecol` has `overflow-x: clip`, and that `.eh` has `flex-wrap: wrap` (US1 scenario 2, US3 scenarios 1 and 4, edge case "The panel open on a 1,440 px window", SC-002) (tests/unit/email-panel-layout.test.ts)
- [ ] T028 [US1] Make the page column a size container, stack `.recordcols` by its width (899 px) in place of the 1,279 px window rule, add `overflow-x: clip` to it, and let `.eh` wrap (`flex-wrap: wrap`, first child `flex: 1 1 200px`) (plan Fix round 1) (src/app/globals.css)
- [ ] T029 [US1] Run `npm test && npm run typecheck`. Then open a person page with an email on the timeline at 1,440 px (panel open, then folded) and check that the columns stack when open and sit side by side when folded, that the email entries read on full lines, and that [ REPLY ALL ] / [ FORWARD ] / [ SCHEDULE ACTIVITY ] can be clicked (edge case "The panel open on a 1,440 px window") (src/app/globals.css)
