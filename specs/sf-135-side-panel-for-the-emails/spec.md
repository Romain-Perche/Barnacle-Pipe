# Feature Specification: Side panel for the emails

**Feature Branch**: `factory/sf-135-side-panel-for-the-emails`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "Currently, emails are sent by clicking on a button then a side-panel opens where you can type the mail then you send it. its ugly and not ux-friendly. i want something like Pipedrive: a mail side-panel that's ALWAYS there, and reuses ui elements from classic mail services"

## Clarifications

### Session 2026-12-01

- Q: Which design? → A: A, the mail panel on the right of the record page, always open, folds to a thin strip. The
  panel must be larger than in the first drawing, and the page keeps every section it has today (// NEXT ACTIVITIES
  and // FILES included).
- Design: A, a wide mail panel docked on the right of deal, person, organisation and conversation pages, always open,
  beside the full page (header, stage bar, both columns); nothing dims or covers the page.
- Q: Where does the email form show? → A: On deal, person and organisation pages and the conversation page; the board's
  deal drawer links to the deal page with the form ready.
- Q: Text formatting in the email? → A: Plain text, as today; the mail-program look comes from the layout only.
- Q: Leaving the page with something typed: which leaves ask? → A: A hard leave (reload, closing the tab, typing another
  address) through the browser's own confirmation, and a click on a link to another page of the app through a
  confirmation with the same meaning; the browser's back button is not guarded (decided by the factory, to confirm)
- Q: With the panel open on a 1,440 px window the timeline column is too narrow: how to fix it? → A: A, stack the
  record's two columns by the room left beside the panel (not by the window width) and let an email's buttons wrap to a
  second line; folded, the two columns come back; the panel keeps its 520 px minimum (alexis@barnacle.ai)

## Why

Today a user writes an email from a deal, person or organisation by pressing [ WRITE EMAIL ] in the // TIMELINE
heading (SF-129). A tall box then opens over the dimmed page; reply, reply all and forward open the same box (SF-130).
The page behind is hidden while the user writes, the form looks like a CRM form (labelled grid, "Text" box, bracket
buttons for attachments), and the user must open it again for each email. The team moves from Pipedrive, where the
email form sits on the record page and looks like a normal mail program. This change makes the email form always
present on the record page and makes it look and behave like a common mail program (Gmail, Outlook). What an email
does once sent does not change: SF-129 and SF-130 rules stay (limits, attachments, Gmail states, timeline entry,
links, Last contacted, "Email sent to …").

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Write an email without opening a box (Priority: P1)

A user with a working Gmail opens a deal, person or organisation page. The email panel is already docked on the right
of the page, beside the record, and the page is not dimmed or covered. The user types and sends without pressing a
button to open it.

**Why this priority**: This is the core ask: the email form is "always there".

**Independent Test**: Open Robin Leftfake's person page as Ada Fake (fake Gmail connected), type a subject and a text
in the form already on the page, send, and see the new EMAIL entry on the timeline.

**Acceptance Scenarios**:

1. **Given** Ada Fake has a working Gmail, **When** she opens Robin Leftfake's person page, **Then** the email panel
   shows on the right of the page with From "ada@barnacle.ai", To holding Robin Leftfake's first address, an empty
   Subject and an empty text; at its left the page still shows // DETAILS, the note box, // NEXT ACTIVITIES, // FILES
   and // TIMELINE, and no dimmed layer covers them.
2. **Given** a window 1,440 px wide, **When** the user opens a person page, **Then** the email panel is at least 520 px
   wide and runs the full height of the window, and the page header, // DETAILS and // TIMELINE show at its left
   without being covered.
3. **Given** the same page, **When** she types the subject "Fake follow-up" and a text and presses [ SEND ], **Then**
   the notice "Email sent to Robin Leftfake …" shows, the timeline shows a new EMAIL entry "Fake follow-up", and the
   email form is empty again (To back to Robin Leftfake's first address, Subject and text empty, no attachments).
4. **Given** a deal page whose deal has a main person, **When** the user opens it, **Then** the email panel shows with
   To holding the main person's first address (as SF-129), and the stage bar, the summary and both columns show at its
   left.
5. **Given** an organisation page, **When** the user opens it, **Then** the email panel shows with an empty To (as
   SF-129).
6. **Given** the user has typed a subject and a text in the panel, **When** they add a note, tick an activity or press
   the timeline's "more" on the same page, **Then** the subject and the text are still in the panel afterwards.
7. **Given** the user presses ⇥ at the top of the panel, **When** they look at the page, **Then** the panel is a thin
   strip on the right edge with "// EMAIL" and the record's columns take the freed width; **When** they reload the page
   or open another record page, **Then** the panel is folded there too; pressing the strip unfolds it.
8. **Given** a deal open in the board's deal drawer, **When** the user presses [ WRITE EMAIL ] in the drawer, **Then**
   the deal page opens with the email panel unfolded as a new email for that deal.

---

### User Story 2 - A form that looks like a mail program (Priority: P1)

The email panel uses the parts people know from Gmail and Outlook: one line per field with the name at its left, Cc
and Bcc hidden behind "Cc" and "Bcc" links on the To line, a bare Subject line, a big writing area with a light hint,
and a bottom bar with [ SEND ] first and a paperclip to attach, in the app's own colors and type (docs/DESIGN.md). The
text stays plain text (no formatting bar).

**Why this priority**: The person called the present box "ugly and not UX-friendly"; the look is half of the ask.

**Independent Test**: Open any record page with Gmail working and check each part listed in the scenarios.

**Acceptance Scenarios**:

1. **Given** the email form on a record page, **When** the user looks at it, **Then** it shows, top to bottom: the
   heading "// NEW EMAIL", From, To with "Cc" and "Bcc" at the right of the To line, Subject, the writing area with the
   hint "Write your email…", and a bottom bar with [ SEND ], a paperclip button and "0 of 25 MB"; it has no
   formatting buttons (bold, italic, lists, links).
2. **Given** the form, **When** the user presses "Cc", **Then** a Cc line shows under To with the cursor in it, and
   "Cc" no longer shows on the To line; the same for "Bcc".
3. **Given** a reply (SF-130) prefilled with Cc addresses, **When** the form opens, **Then** the Cc line already shows.
4. **Given** the To line, **When** the user types an address and presses Enter, comma, semicolon or space, or pastes
   several addresses, **Then** each becomes a chip with ×, as today (SF-129); an address of a CRM person the user can
   see shows the person's name.
5. **Given** the form, **When** the user presses the paperclip, **Then** a small menu offers "From your computer" and,
   when the record has files, "From this deal" / "From this person" / "From this organisation" with the list of its
   files; each chosen file shows as a chip with its size above the bottom bar.

---

### User Story 3 - Reply and forward in the same place (Priority: P2)

[ REPLY ], [ REPLY ALL ] and [ FORWARD ] on an EMAIL entry fill the same email panel on the page, instead of opening a
box over the page. The conversation page (SF-127) has the panel too, used for replies and forwards only.

**Why this priority**: Without it a user would see two different ways to write email on one page.

**Independent Test**: On Robin Leftfake's page, press [ REPLY ] on the "Fake proposal" entry and send.

**Acceptance Scenarios**:

1. **Given** the form is empty, **When** the user presses [ REPLY ] on an EMAIL entry, **Then** the form's heading
   becomes "// REPLY", To / Subject are prefilled as SF-130 says, the quoted earlier email shows read-only under the
   writing area, and the page is not dimmed.
2. **Given** a reply in the form, **When** the user presses the form's [ DISCARD ], **Then** the form goes back to a new
   empty email ("// NEW EMAIL", To as in User Story 1).
3. **Given** the user has typed text in the form, **When** they press [ REPLY ] on an entry, **Then** the app asks
   "Discard the email you are writing?" with [ DISCARD ] and [ KEEP WRITING ]; [ KEEP WRITING ] leaves the form as it
   was, [ DISCARD ] fills it for the reply.
4. **Given** the panel is folded, **When** the user presses [ FORWARD ] on an EMAIL entry, **Then** the panel unfolds
   with "// FORWARD" and the forwarded email's attachments as chips.
5. **Given** the conversation page "Fake proposal" (SF-127), **When** the user opens it, **Then** the panel on the right
   shows "Press [ REPLY ], [ REPLY ALL ] or [ FORWARD ] on an email to write here." and no form.
6. **Given** the same conversation page, **When** the user presses [ REPLY ] on an email and sends, **Then** "Email sent
   to …" shows on the conversation page (as SF-130) and the panel goes back to the line of scenario 5.

---

### User Story 4 - The form when Gmail does not work (Priority: P2)

The form tells the user why they cannot send, in the same place.

**Why this priority**: The form is always on the page, so every user sees it, connected or not.

**Independent Test**: Open a record page as a user with no Gmail connection.

**Acceptance Scenarios**:

1. **Given** the user has no Gmail connection, **When** they open a record page, **Then** the email panel shows "Connect
   your Gmail in Settings to send email from the CRM." and [ GO TO SETTINGS ], and no form.
2. **Given** the user's Gmail needs reconnecting, **When** they open a record page, **Then** it shows "Reconnect your
   Gmail in Settings to send email from the CRM." and [ GO TO SETTINGS ].
3. **Given** Gmail is off for the app, **When** a user opens a record page, **Then** no email panel shows at all and the
   record's columns use the whole width.
4. **Given** Gmail refuses at send time, **When** the user presses [ SEND ], **Then** the message shows above the form,
   everything typed stays, and [ SEND ] is gone (as SF-129).

### Edge Cases

- **Archived record**: the email panel does not show (as [ WRITE EMAIL ] today); the record's columns use the whole
  width.
- **A refusal** (no To, no subject, a bad address, over 100 addresses, subject over 250 or text over 100,000
  characters): the message shows in the form above the bottom bar and everything typed stays (SF-129 texts).
- **Attachments over 25 MB in total**: "Attachments can be 25 MB in total at most." shows until files are removed;
  [ SEND ] sends nothing (SF-129).
- **Leaving the page with something typed** (link, sidebar, browser back): the browser asks to confirm leaving; when
  the user stays, the form is unchanged.
- **Sending twice by double-clicking [ SEND ]**: one email goes out; the timeline shows one new EMAIL entry (SF-129).
- **A reply to an email the user can no longer see**: the panel shows "This conversation doesn't exist or you can't see
  it." and goes back to a new empty email on [ DISCARD ].
- **A narrow window** (under 1,280 px wide): the panel still shows on the right; the record's two columns show one
  above the other at its left; nothing covers // DETAILS or // TIMELINE, and ⇥ folds the panel.
- **The panel open on a 1,440 px window** (also wider ones, until the page at the left of the panel has room for two
  readable columns): the record's two columns show one above the other at the left of the panel; an EMAIL entry's
  subject and preview read on full lines (never one character per line), and its [ REPLY ], [ REPLY ALL ] and
  [ FORWARD ] are all at the left of the panel and can be pressed. Folded, the same page shows its two columns side by side.
- **Old addresses** (`?email=new`, `?email=reply-<id>` …, from bookmarks or notifications): they open the page with the
  panel unfolded and ready for that new email or reply.
- **The board's deal drawer of an archived deal**: no [ WRITE EMAIL ] shows in the drawer (as today).
- **A record the user cannot see** (`?email=new` on it): the page shows its usual "doesn't exist" page; no panel.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The deal page, the person page and the organisation page MUST show the email panel at all times for a
  record that is not archived: docked on the right of the page, the full height of the window, beside the page header,
  the stage bar (deal page) and both columns, without a button to open it and without dimming or covering the page.
- **FR-001a**: Unfolded, the panel MUST be at least 520 px wide on a window 1,440 px wide (wider than the first
  drawing, as the person asked). The record page MUST keep every section it has today at the panel's left: // DETAILS,
  // MORE DETAILS, the note box, // NEXT ACTIVITIES, // FILES and // TIMELINE.
- **FR-002**: The email panel MUST start as a new email: From the user's Gmail address, To as SF-129 (the person's or the
  deal's main person's first address; empty for an organisation), empty Subject and text, no attachments.
- **FR-003**: The form MUST use mail-program parts: one line per field with its name at the left; "Cc" and "Bcc" links
  on the To line that each show their line; a bare Subject line; a writing area with the hint "Write your email…"; a
  bottom bar with [ SEND ] first, a paperclip that opens the attachment choices, and the "n of 25 MB" count; the
  heading "// NEW EMAIL", "// REPLY", "// REPLY ALL" or "// FORWARD". The text MUST stay plain text, with no formatting
  buttons.
- **FR-004**: The form MUST keep everything SF-129 and SF-130 allow: address chips, CRM names on chips, record files,
  files from the computer with their progress, forwarded attachments, the read-only quote, the footer line, the limits,
  the messages and the Gmail states.
- **FR-005**: The user MUST be able to fold the email panel to a thin strip and unfold it; the app MUST remember this
  choice for that user on all record pages and the conversation page. A reply, reply all, forward or `?email=` address
  MUST unfold it.
- **FR-006**: After a send, the form MUST show the "Email sent to …" notice, become a new empty email again and the
  timeline MUST show the sent email, without the user leaving the page.
- **FR-007**: [ REPLY ], [ REPLY ALL ] and [ FORWARD ] MUST fill the same email panel (on record pages and on the
  conversation page) instead of opening a box over the page. On the conversation page the panel MUST offer no new
  email: until a reply or forward is chosen it shows the line "Press [ REPLY ], [ REPLY ALL ] or [ FORWARD ] on an
  email to write here.".
- **FR-008**: The form MUST have [ DISCARD ]; with something typed or attached, replacing it (a reply, a forward,
  [ DISCARD ]) MUST ask "Discard the email you are writing?" first.
- **FR-009**: What the user typed MUST stay in the form while they use the rest of the page (notes, activities, files,
  timeline "more"), and leaving the page with something typed MUST ask for confirmation.
- **FR-010**: Without a working Gmail the email panel MUST show the SF-129 message and [ GO TO SETTINGS ]; with Gmail off
  it MUST not show.
- **FR-011**: The [ WRITE EMAIL ] button in the // TIMELINE heading MUST go away from record pages (the form is already
  there); the addresses `?email=…` MUST keep working and put the form in that state.
- **FR-012**: The board's deal drawer MUST keep [ WRITE EMAIL ] (not for an archived deal); it MUST open the deal page
  with the email panel unfolded as a new email for that deal. The drawer holds no email form.
- **FR-013**: Every text of the panel MUST come from the app's message list; nothing from the address is shown.

### Key Entities

- **Email panel preference**: per user, whether the email panel is folded or open.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: From opening a person page, a user sends an email with 0 clicks before typing (today: 1 click on
  [ WRITE EMAIL ]).
- **SC-002**: While writing, 100% of the record's details and timeline stay visible on a 1,440 px wide window (today:
  covered by the dimmed layer and the 760 px box).
- **SC-003**: Every SF-129 and SF-130 acceptance scenario still passes through the new email panel.
