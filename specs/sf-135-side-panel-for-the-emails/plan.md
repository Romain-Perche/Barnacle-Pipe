# Plan: Side panel for the emails (SF-135)

## Summary

Replace the dimmed-page email box (`EmailOverlay` + `EmailBox`, opened by `?email=`) with an always-present panel docked
on the right of the deal, person, organisation and conversation pages. Design A of the spec. A server component
(`EmailDock`) wraps each page's content in a two-column frame (page | panel) and reads: the Gmail state, the "new email"
box, the box asked by `?email=` (reply, reply all, forward) and the user's folded/open preference. One client component
(`EmailPanel`) keeps the form state while the page re-renders (notes, activities, "more" all go through `router.refresh()`
or same-page navigation, so the client component is never remounted), folds, asks "Discard the email you are
writing?" and guards leaving. The form itself (`EmailForm`, the old `EmailBox` body) is restyled as a mail program (one line per field,
Cc/Bcc links, hint, paperclip menu, bottom bar). Nothing changes in the send path (`compose.ts`, `reply.ts`, the two
server actions' checks, Gmail, Storage). The one new stored thing is a per-user column for folded/open.
The board's deal drawer keeps [ WRITE EMAIL ] but it links to the deal page (`/deals/<id>?email=new`); the board holds no
panel.

## Technical context

- Next.js 16 App Router, React 19, plain CSS in `src/app/globals.css`, text in `src/server/messages.ts`, postgres.js,
  Vitest (node; `// @vitest-environment happy-dom` for the client panel).
- Touched: `src/app/(app)/records/` (`EmailOverlay.tsx` → `EmailDock.tsx`, `EmailBox.tsx` → `EmailPanel.tsx` + `EmailForm.tsx`,
  `RecordTimeline.tsx`, `email-actions.ts`), pages `people/[id]`, `organisations/[id]`, `deals/[id]`, `emails/[id]`,
  `deals/page.tsx` (board), `deals/DealDrawer.tsx`, `globals.css`, `messages.ts`, `migrations/`, `src/server/emails/`.
- No outside service is called by new code: sends still go through SF-129/SF-130 actions (Gmail, Storage as before). No new
  package. No blueprints.

## Changes

1. **Migration `migrations/0023_email_panel_pref.sql`**: `alter table users add column email_panel_folded boolean not null
   default false;` (users already has RLS on; transaction-safe statement only).
2. **`src/server/emails/panel-pref.ts`** (new): `emailPanelFolded(userId): Promise<boolean>`, `setEmailPanelFolded(userId, folded)`
   (a plain `update users … where id = ${userId}`).
3. **`src/server/emails/panel-rules.ts`** (new, pure, client-safe): `isDirty({ to, cc, bcc, subject, text, drafts, fileIds,
   uploads, forwarded }, initial)` — true when anything differs from the box's own start (To/Cc as prefilled, forwarded as
   prefilled counts as not dirty; typed subject over a reply's prefilled subject counts); `dockMode(recordPage, fresh, gmail)`
   → `"none" | "panel"` (gmail `off` → none; a record page with no fresh box, i.e. archived or hidden → none; the conversation
   page → panel).
4. **`src/server/messages.ts`**: add `compose_cc` "Cc", `compose_bcc` "Bcc", `compose_write_hint` "Write your email…",
   `compose_attach_menu` "Attach files", `compose_attach_computer_item` "From your computer", `compose_discard` "[ DISCARD ]",
   `compose_discard_ask` "Discard the email you are writing?", `compose_keep_writing` "[ KEEP WRITING ]", `panel_heading`
   "// EMAIL", `panel_fold` "Fold the email panel", `panel_unfold` "Unfold the email panel", `panel_conversation_empty` "Press
   [ REPLY ], [ REPLY ALL ] or [ FORWARD ] on an email to write here.", `compose_leave_confirm` "You have an email you are
   writing. Leave this page and lose it?"; template `compose_attach_from(kind)` → "From this deal" / "From this person" /
   "From this organisation". `compose_heading` stays "// NEW EMAIL" and is shown alone (no record name). Delete texts that become
   unused (`compose_cancel`, `compose_close`, `compose_attach_computer`, `compose_attach_record`) only if no test or code keeps them.
5. **`src/app/(app)/records/email-actions.ts`**: add `setEmailPanelFoldedAction(folded: boolean)` (`requireUser()` first, boolean
   check, calls `setEmailPanelFolded`). `sendEmailFromRecord` / `sendEmailReply` unchanged (`back` is still checked by `isSafeNext`).
6. **`src/app/(app)/records/EmailDock.tsx`** (new, server; replaces `EmailOverlay.tsx`, delete it): props `{ viewerId, target:
   Target | null, email?: string, back: string, recordPage: boolean, children }`. Steps: `ask = parseEmailParam(email)`;
   `gmail = gmailState(await connectionOf(viewerId))`; `fresh = target ? await emailBox(viewerId, composeTarget(target)) : null`
   (null for hidden/archived); `box` = ask is reply-ish ? (record hidden/archived → record null as before) `await replyBox(...)`
   : `fresh`; `folded = ask ? false : await emailPanelFolded(viewerId)`. If `dockMode` is `none` return `<>{children}</>`. Otherwise
   `<div className="withpanel"><div className="pagecol">{children}</div><EmailPanel box fresh ask={ask ? email : null} gmail
   folded back recordName/></div>`. `?email=` text is never shown: only the parsed ask drives the box, and the client gets the
   raw param only as an opaque change key.
7. **`src/app/(app)/records/EmailPanel.tsx`** (new, client): the shell. State: `current` (a `Box | null`, initially `box`), `formKey`,
   `folded`, `pending` (a reply waiting for the discard answer), `dirty` ref set by the form's `onDirty`. Behaviour:
   - Fold button ⇥ at the top: sets state and calls `setEmailPanelFoldedAction`; folded renders a thin strip (button with "// EMAIL"
     vertical) that unfolds. A new `ask` unfolds and persists "open".
   - `useEffect` on `ask`/`box`: when `ask` is present and not the one already handled: not dirty → adopt `box`, bump `formKey`;
     dirty → show the confirm bar "Discard the email you are writing?" with [ DISCARD ] (adopt) / [ KEEP WRITING ] (drop). In
     all cases `router.replace(back, { scroll: false })` removes `email=`; `handled` resets when `ask` is null (same link works again).
   - Form [ DISCARD ] (also on the missing-email box): dirty → same confirm; then `current = fresh` (null on the conversation page →
     the line `panel_conversation_empty`), new `formKey`.
   - After a sent answer from the form: `current = fresh` with a new `sendKey` made by `crypto.randomUUID()`, new `formKey`,
     `router.refresh()` (the flash "Email sent to …" and the timeline come from the server; shown in the panel from the flash
     already read by the page — see step 10).
   - Leave guard while dirty: a `beforeunload` listener, and a capture-phase `click` listener on same-origin `<a>` to another
     pathname that calls `window.confirm(messages.compose_leave_confirm)` and cancels the click when refused. Listeners removed
     when not dirty or on unmount.
   - Gmail not ok on a conversation page with no box: shows the Gmail message + [ GO TO SETTINGS ] (as `GMAIL_TEXT` today).
8. **`src/app/(app)/records/EmailForm.tsx`** (new, client; from `EmailBox.tsx`, which is deleted): same state, `send`, uploads, chips,
   limits, `panelView`, refusals; markup rebuilt: heading (`compose_heading` or `reply.heading`), rows `.erow` with the name at the
   left (From; To with `Cc` / `Bcc` link buttons at the right of the line — a pressed one shows its line and focuses it, a reply with
   Cc starts with Cc shown; Bcc likewise), bare Subject input (no label box), `<textarea placeholder={compose_write_hint}>` filling the
   free height, the read-only quote under it, attachment chips above the bottom bar, bottom bar: [ SEND ] first, paperclip
   `<details className="attachpick">` menu ("From your computer" triggers the hidden file input; "From this deal/person/organisation"
   lists the offered record files), `n of 25 MB`, [ DISCARD ] at the right; footer line. Props: `box`, `onSent`, `onDiscard`,
   `onDirty`; no `back`, no overlay, no `role="dialog"`. Everything typed or from the database is a text node.
9. **Pages** — wrap the returned content in `EmailDock` (and delete the `EmailOverlay` line): `people/[id]/page.tsx`,
   `organisations/[id]/page.tsx`, `deals/[id]/page.tsx` (`recordPage`, target the record, `back` = the page's own address),
   `emails/[id]/page.tsx` (`recordPage={false}`, target as today, `back={here}`). Keep each page's `maxDuration = 60`. Pass
   `RecordTimeline` the same `emailBase` (reply buttons keep `?email=reply-<id>` links) without the heading button.
10. **Flash**: the pages already read `email_sent` and show `NoteNotices`/notice at the top of the page; keep that (the notice shows in
    the page at the left of the panel, "Email sent to …"). No change except it must show after the client-side refresh (it does:
    `router.refresh()` re-reads the cookie; keep `src/proxy.ts` behaviour).
11. **`records/RecordTimeline.tsx`**: the heading's [ WRITE EMAIL ] link only when a new prop `writeEmail` is true (the board's
    drawer); record pages no longer pass it. Reply buttons unchanged.
12. **Board**: `deals/DealDrawer.tsx` gets `emailBase={`/deals/${deal.id}?email=`}` and `writeEmail`; `deals/page.tsx` stops passing the board's
    `emailBase` and removes its `EmailOverlay` (and `email` from its params). A drawer of an archived deal: no button (existing
    `!archived` check).
13. **`globals.css`**: remove the `.sidepanel`/`.sideoverlay` email rules that only the old box used (keep `.sidepanel .k/.warn` if
    shared; check usage with grep) and add `.withpanel { display: grid; grid-template-columns: minmax(0, 1fr) auto; margin: -32px -40px;
    min-height: 100vh }`, `.withpanel > .pagecol { padding: 32px 40px; min-width: 0 }`, `.emailpanel { position: sticky; top: 0; height:
    100vh; width: clamp(520px, 38vw, 680px); border-left: 0.5px solid var(--line); background: var(--paper); display: flex;
    flex-direction: column }` (≥ 520 px at 1,440 px: 38vw = 547 px), `.emailpanel.folded { width: 44px }` with the vertical "// EMAIL", mail
    form rows (`.erow` grid `64px 1fr`, hairline separators, bare subject), the full-height textarea, bottom bar, paperclip menu,
    and `@media (max-width: 1279px) { .withpanel .recordcols { grid-template-columns: 1fr } }`. Colours and type from `docs/DESIGN.md`
    only (var(--…) already in the file). No dimmed layer.
14. **Docs**: `docs/DECISIONS.md` one line: the email form is a docked, foldable panel, not a box; the drawer links to the deal page;
    the preference is per user in `users.email_panel_folded`. `AGENTS.md` layout paragraph for SF-129/130 UI updated to the new file names.
15. **Seed/fake**: nothing (Ada Fake's fake Gmail and the "Fake proposal" conversation already exist).

## Fix round 1

**Problem** (AI review, code review): on a 1,440 px window with the panel open, the record page's right column (note box,
// NEXT ACTIVITIES, // FILES, // TIMELINE) is about 220 px wide. EMAIL entries wrap one character per line, and
[ REPLY ALL ] / [ FORWARD ] / [ SCHEDULE ACTIVITY ] end up under the panel, so they cannot be pressed (US1 scenario 2 and
US3 scenarios 1 and 4 fail).

**Cause**: the page column is 1,440 − 220 (sidebar) − 547 (panel) − 80 (padding) = 593 px. `.recordcols` keeps two columns
there, because the only rule that stacks them inside the panel layout is `@media (max-width: 1279px)`, which looks at the
**window** and not at the room the page column has. The grid gives the details column its full 380 px first, leaving the
timeline column about 180 px. Inside it, `.eh` (an email's top line) is a non-wrapping flex row whose `.acts.mini` buttons
have `flex-shrink: 0`. So the text squeezes to one character and the buttons spill past the column's right edge, under the
sticky panel. The panel itself is right: the spec asks for at least 520 px.

**Options**
1. **(recommended) Stack the columns based on the page column's own width.** Make `.withpanel > .pagecol` a size container
   and stack `.recordcols` with an `@container` rule when that column is narrower than 900 px of content. Also let
   `.eh` wrap so its buttons can never push out of the column. This works whether the panel is folded or open, and for any
   panel width from the clamp. Open at 1,440 px gives one stacked column about 593 px wide. Folded at 1,440 px gives 1,096 px, so two
   columns with the timeline about 684 px.
2. Raise the window media query (for example to `max-width: 1799px`). This is simple, but it also stacks the columns when the panel
   is folded and plenty of room is left, and it breaks again if the panel's clamp changes.
3. Narrow the panel. This goes against FR-001a and US1 scenario 2 (at least 520 px at 1,440 px).

**Chosen**: option 1 (answer "A", alexis@barnacle.ai, 2026-12-01).

**Fix (option 1)**, only in `src/app/globals.css`:
- `.withpanel > .pagecol { padding: 32px 40px; min-width: 0; container-type: inline-size; container-name: pagecol; }`
  (`inline-size` only, so the height still follows the content).
- Replace `@media (max-width: 1279px) { .withpanel .recordcols { grid-template-columns: 1fr; } }` with
  `@container pagecol (max-width: 899px) { .recordcols { grid-template-columns: 1fr; } }`. The 900 px is 280 px details + 32 px
  gap + the timeline's grid (72 px tag + 12 + text + 12 + buttons) needing about 500 px to read on full lines. Keep the
  `@media (max-width: 1000px)` rule for pages without the panel.
- `.eh { …; flex-wrap: wrap; }` and `.eh > :first-child { min-width: 0; flex: 1 1 200px; }`, so when the line is short the
  buttons drop under the subject instead of squeezing it or spilling out.
- `.withpanel > .pagecol { overflow-x: clip; }`, a safety net: nothing from the page column is ever drawn under the panel.
  It is `clip`, not `hidden`, so no scroll container is created and nothing sticky inside the page breaks.

No markup, server or message change: `EmailDock.tsx` already renders `<div className="pagecol">`.

**Test**: a unit test reads `src/app/globals.css` (the layout can't be measured in happy-dom). It checks that
`.withpanel > .pagecol` declares `container-type: inline-size`, that an `@container` rule of at most 899 px sets
`.recordcols` to `grid-template-columns: 1fr`, that no `@media (max-width: 1279px)` `.withpanel .recordcols` rule is left, and
that `.eh` has `flex-wrap: wrap`. The AI review checks the real layout through the new edge case in `spec.md`
("The panel open on a 1,440 px window").

Files: `src/app/globals.css`, `tests/unit/email-panel-layout.test.ts` (new).
