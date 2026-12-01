# Feature Specification: Side panel for the emails

**Feature Branch**: `factory/sf-135-side-panel-for-the-emails`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "Currently, emails are sent by clicking on a button then a side-panel opens where you can type the mail then you send it. its ugly and not ux-friendly. i want something like Pipedrive: a mail side-panel that's ALWAYS there, and reuses ui elements from classic mail services"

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

A user with a working Gmail opens a deal, person or organisation page. The email form is already on the page, beside
the record, and the page is not dimmed or covered. The user types and sends without pressing a button to open it.

**Why this priority**: This is the core ask: the email form is "always there".

**Independent Test**: Open Robin Leftfake's person page as Ada Fake (fake Gmail connected), type a subject and a text
in the form already on the page, send, and see the new EMAIL entry on the timeline.

**Acceptance Scenarios**:

1. **Given** Ada Fake has a working Gmail, **When** she opens Robin Leftfake's person page, **Then** the email form
   shows on the page with From "ada@barnacle.ai", To holding Robin Leftfake's first address, an empty Subject and an
   empty text, and the details, notes and timeline stay visible and usable (no dimmed layer).
2. **Given** the same page, **When** she types the subject "Fake follow-up" and a text and presses [ SEND ], **Then**
   the notice "Email sent to Robin Leftfake …" shows, the timeline shows a new EMAIL entry "Fake follow-up", and the
   email form is empty again (To back to Robin Leftfake's first address, Subject and text empty, no attachments).
3. **Given** a deal page whose deal has a main person, **When** the user opens it, **Then** the email form shows with
   To holding the main person's first address (as SF-129).
4. **Given** an organisation page, **When** the user opens it, **Then** the email form shows with an empty To (as
   SF-129).
5. **Given** the user has typed in the form, **When** they add a note, tick an activity or open an EMAIL entry's
   conversation in the same page area, **Then** after the page reloads its part, what was typed in the email form is
   still there.
6. **Given** the user folds the email form, **When** they reload the page or open another record page, **Then** the
   form shows folded there too; unfolding it shows it again.

---

### User Story 2 - A form that looks like a mail program (Priority: P1)

The email form uses the parts people know from Gmail and Outlook: one line per field with the name at its left, Cc and
Bcc hidden behind "Cc" and "Bcc" links on the To line, a bare Subject line, a big writing area with a light hint, and a
bottom bar with [ SEND ] first and a paperclip to attach, in the app's own colors and type (docs/DESIGN.md).

**Why this priority**: The person called the present box "ugly and not UX-friendly"; the look is half of the ask.

**Independent Test**: Open any record page with Gmail working and check each part listed in the scenarios.

**Acceptance Scenarios**:

1. **Given** the email form on a record page, **When** the user looks at it, **Then** it shows, top to bottom: the
   heading "// NEW EMAIL", From, To with "Cc" and "Bcc" at the right of the To line, Subject, the writing area with the
   hint "Write your email…", and a bottom bar with [ SEND ], a paperclip button and "0 of 25 MB".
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

[ REPLY ], [ REPLY ALL ] and [ FORWARD ] on an EMAIL entry fill the same email form on the page, instead of opening a
box over the page.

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
4. **Given** the conversation page of an email (SF-127), **When** the user presses [ REPLY ], **Then** the form fills
   on that page in the same way, and after sending "Email sent to …" shows on the conversation page (as SF-130).

---

### User Story 4 - The form when Gmail does not work (Priority: P2)

The form tells the user why they cannot send, in the same place.

**Why this priority**: The form is always on the page, so every user sees it, connected or not.

**Independent Test**: Open a record page as a user with no Gmail connection.

**Acceptance Scenarios**:

1. **Given** the user has no Gmail connection, **When** they open a record page, **Then** the email area shows "Connect
   your Gmail in Settings to send email from the CRM." and [ GO TO SETTINGS ], and no form.
2. **Given** the user's Gmail needs reconnecting, **When** they open a record page, **Then** it shows "Reconnect your
   Gmail in Settings to send email from the CRM." and [ GO TO SETTINGS ].
3. **Given** Gmail is off for the app, **When** a user opens a record page, **Then** no email area shows at all.
4. **Given** Gmail refuses at send time, **When** the user presses [ SEND ], **Then** the message shows above the form,
   everything typed stays, and [ SEND ] is gone (as SF-129).

### Edge Cases

- **Archived record**: the email area does not show (as [ WRITE EMAIL ] today); the page shows no email form.
- **A refusal** (no To, no subject, a bad address, over 100 addresses, subject over 250 or text over 100,000
  characters): the message shows in the form above the bottom bar and everything typed stays (SF-129 texts).
- **Attachments over 25 MB in total**: "Attachments can be 25 MB in total at most." shows until files are removed;
  [ SEND ] sends nothing (SF-129).
- **Leaving the page with something typed** (link, sidebar, browser back): the browser asks to confirm leaving; when
  the user stays, the form is unchanged.
- **Sending twice by double-clicking [ SEND ]**: one email goes out; the timeline shows one new EMAIL entry (SF-129).
- **A reply to an email the user can no longer see**: the form shows "This conversation doesn't exist or you can't see
  it." and goes back to a new empty email on [ DISCARD ].
- **A narrow window** (under 1,100 px wide): the form still shows on the page and can be folded; nothing covers the
  record's details.
- **Old addresses** (`?email=new`, `?email=reply-<id>` …, from bookmarks or notifications): they still open the page
  with the form ready for that new email or reply.
- **The board's deal drawer**: see FR-012.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The deal page, the person page and the organisation page MUST show the email area at all times for a
  record that is not archived, without a button to open it and without dimming or covering the page.
- **FR-002**: The email area MUST start as a new email: From the user's Gmail address, To as SF-129 (the person's or the
  deal's main person's first address; empty for an organisation), empty Subject and text, no attachments.
- **FR-003**: The form MUST use mail-program parts: one line per field with its name at the left; "Cc" and "Bcc" links
  on the To line that each show their line; a bare Subject line; a writing area with the hint "Write your email…"; a
  bottom bar with [ SEND ] first, a paperclip that opens the attachment choices, and the "n of 25 MB" count; the
  heading "// NEW EMAIL", "// REPLY", "// REPLY ALL" or "// FORWARD".
- **FR-004**: The form MUST keep everything SF-129 and SF-130 allow: address chips, CRM names on chips, record files,
  files from the computer with their progress, forwarded attachments, the read-only quote, the footer line, the limits,
  the messages and the Gmail states.
- **FR-005**: The user MUST be able to fold the email area to a thin strip and unfold it; the app MUST remember this
  choice for that user on all record pages.
- **FR-006**: After a send, the form MUST show the "Email sent to …" notice, become a new empty email again and the
  timeline MUST show the sent email, without the user leaving the page.
- **FR-007**: [ REPLY ], [ REPLY ALL ] and [ FORWARD ] MUST fill the same email area (on record pages and on the
  conversation page) instead of opening a box over the page.
- **FR-008**: The form MUST have [ DISCARD ]; with something typed or attached, replacing it (a reply, a forward,
  [ DISCARD ]) MUST ask "Discard the email you are writing?" first.
- **FR-009**: What the user typed MUST stay in the form while they use the rest of the page (notes, activities, files,
  timeline "more"), and leaving the page with something typed MUST ask for confirmation.
- **FR-010**: Without a working Gmail the email area MUST show the SF-129 message and [ GO TO SETTINGS ]; with Gmail off
  it MUST not show.
- **FR-011**: The [ WRITE EMAIL ] button in the // TIMELINE heading MUST go away from record pages (the form is already
  there); the addresses `?email=…` MUST keep working and put the form in that state.
- **FR-012**: The board's deal drawer MUST keep a way to write an email to the deal [NEEDS CLARIFICATION: in the drawer,
  or a link to the deal page with the form ready].
- **FR-013**: Every text of the area MUST come from the app's message list; nothing from the address is shown.

### Key Entities

- **Email area preference**: per user, whether the email area is folded or open on record pages.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: From opening a person page, a user sends an email with 0 clicks before typing (today: 1 click on
  [ WRITE EMAIL ]).
- **SC-002**: While writing, 100% of the record's details and timeline stay visible on a 1,440 px wide window (today:
  covered by the dimmed layer and the 760 px box).
- **SC-003**: Every SF-129 and SF-130 acceptance scenario still passes through the new email area.
