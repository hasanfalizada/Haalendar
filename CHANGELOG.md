<!-- +++===+++ 2026-11-11 — Hasan Alizada — HAAL-156. The changelog of the product, one section per release. -->

# Changelog

What changed in each release of Haalendar, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

Versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html), counted from what an installation relies
on: the settings in `.env`, `compose.yaml`, the backup format and the REST API under `/api/v1`.

- **Major** (2.0.0): something of the above changes so that an installation needs more than the
  [upgrade steps](docs/operations/deployment.md#3-upgrade).
- **Minor** (1.1.0): new features; an upgrade needs nothing but the upgrade steps.
- **Patch** (1.0.1): fixes only.

At every level the database migrates forward by itself and is never migrated back: to return to an earlier version,
restore the backup made before the upgrade ([roll back](docs/operations/deployment.md#roll-back-an-upgrade)).

## [Unreleased]

## [1.10.1] - 2027-01-02

Long checklist items and titles wrap in their editors instead of running out of view. Nothing changes for an
installation: no migration, `.env`, `compose.yaml` and the backup format stay as they are, so an upgrade and a roll-back
to 1.10.0 are the image tag alone ([usual steps](docs/guide/admin/install.md#3-upgrade)).

### Changed

- A long checklist item, in a note and on a card, and a long title of a note or a card go on in the next line while you
  type, so the whole text stays in view, on a phone too (D-169).

## [1.10.0] - 2026-12-30

New: an empty calendar speaks for itself. The day on the hours says when nothing stands at a set time, and an empty day
or week leads to the nearest days with something planned. Nothing changes for an installation: no migration, `.env`,
`compose.yaml` and the backup format stay as they are, so an upgrade and a roll-back to 1.9.1 are the image tag alone
([usual steps](docs/guide/admin/install.md#3-upgrade)).

### Added

- A day on the **Hours** without events at set times says so: its grid is a shade darker under a short line. An empty day
  or week has buttons at its sides to the nearest days with something planned, before and after it (D-168).

## [1.9.1] - 2026-12-30

A fix release for checklists: undoing **Hide checkboxes** keeps the checklist it brings back. Nothing changes for an
installation: no migration, `.env`, `compose.yaml` and the backup format stay as they are, so an upgrade and a roll-back
to 1.9.0 are the image tag alone ([usual steps](docs/guide/admin/install.md#3-upgrade)).

### Fixed

- Undoing **Hide checkboxes** brings the checklist back with its ticks and keeps it. A list made and hidden in one opening
  of the note was one undo step, so its items came back and went away again, and a new note went to the trash; hiding
  and showing the checkboxes are steps of their own now, and an undo of several parts shows its result at once (D-167).
- Switching the checkboxes back and forth quickly cannot double the items.
- The **Undo** of **Hide checkboxes** stands under the button; as a notification it covered **Done**.

## [1.9.0] - 2026-12-29

New: the **History** of a note, card or event brings back what was removed from it, and a checklist is never thrown away
by one tap: **Hide checkboxes** keeps its items as text. The calendar header stays on one line on scaled screens.
Nothing changes for an installation: no migration, `.env`, `compose.yaml` and the backup format stay as they are, so an
upgrade and a roll-back to 1.8.1 are the image tag alone ([usual steps](docs/guide/admin/install.md#3-upgrade)).

### Added

- The **History** of a note, card or event brings back what was removed from it: **Restore** by a checklist item, label,
  person, link, image or comment, **Restore all** for checklist items removed together, and the earlier title or text to
  read and use again (D-166).

### Changed

- A checklist is never thrown away by one tap: **Hide checkboxes** (was **Remove checklist**) turns the items into lines
  of the text, ticks included, with **Undo**; **Show checkboxes** (was **Add checklist**) makes items of them again
  (D-165).

### Fixed

- The calendar header on a scaled screen (125 %, 150 %): **New event** no longer drops alone to a second line on some
  dates.

### Security

- parse5 8.1.1 (GHSA-wp8c-jm64-5g84, high: denial of service through malformed text): used only by the frontend tests,
  never shipped in the image or the browser bundle.
- Pillow 13.0.0 (GHSA-rr9w-vmjp-9cg9, medium, no fixed version yet): the flaw is in `ImageMath`, which Haalendar never
  uses (pictures are only read, turned and resized); the audit exception expires on 2027-01-25.

## [1.8.1] - 2026-12-21

A small release: a link to support the project on Ko-fi, in **About Haalendar**, in README and as the **Sponsor**
button of the repository. Nothing changes for an installation: no migration, `.env`, `compose.yaml` and the backup
format stay as they are, so an upgrade and a roll-back to 1.8.0 are the image tag alone
([usual steps](docs/guide/admin/install.md#3-upgrade)).

### Added

- Supporting the project: a donation link on Ko-fi in **About Haalendar**, in README and as the **Sponsor** button of
  the repository; no reminders in the app (D-164).

## [1.8.0] - 2026-12-20

New: subscribe to a calendar kept elsewhere (Zoho, a calendar server, a list of holidays) by its ICS link — a read-only
calendar that follows the source on an interval of your choice — and notes that save themselves as in Google Keep,
with a checklist that remembers its folded **Checked** group. The database gets two new migrations that run by
themselves on start. `.env`, `compose.yaml` and the backup format stay as they are (the two new settings
`HAALENDAR_ICS_SUBSCRIPTIONS` and `HAALENDAR_ICS_SUBSCRIPTION_MIN_MINUTES` are optional), so an upgrade is the image tag
alone ([usual steps](docs/guide/admin/install.md#3-upgrade)). Going back to 1.7.3 needs the backup made before the
upgrade together with the previous image ([roll back](docs/guide/admin/install.md#roll-back-an-upgrade)).

### Added

- Subscribing to an external calendar by its ICS link (Zoho, a calendar server, a holiday list): the server keeps a
  read-only calendar in line with the link on an interval of 15 min, 1 h, 6 h or 24 h and on request; the links are
  read from public addresses only and stored encrypted; operators can turn it off (`HAALENDAR_ICS_SUBSCRIPTIONS`), and
  it is off in demo mode (D-163, migration 0049). In the calendar list: **Subscribe to a calendar by link**, a
  subscribed calendar marked and read only, **Subscription settings…** with the last read, the interval and **Refresh
  now**.

### Changed

- A note saves itself, as in Google Keep: every change is written about a second after the last one, at once with
  `Ctrl+S` and when the note is closed with **Done**; closing never asks. The changes of one opening are one step of
  **Undo**; a new note left empty is not made, and a note emptied in the editor goes to the trash when it closes
  (D-162).
- A checklist note remembers whether its **Checked** group is folded: it opens as it was left, on every device. Folding
  is saved at once, without a notification (D-161). Migration 0048.

## [1.7.3] - 2026-12-17

A fix release for the calendar sidebar: two quick clicks on the box of a calendar or of a layer of due dates leave it
as it was; with a fix of a development-time dependency. Nothing changes for an installation: no migration, `.env`,
`compose.yaml` and the backup format stay as they are, so an upgrade and a roll-back to 1.7.2 are the image tag alone
([usual steps](docs/guide/admin/install.md#3-upgrade)).

### Fixed

- Two quick clicks on the box of a calendar or of a layer of due dates in the sidebar leave it as it was; before, the
  second click could repeat the first and hide it (D-160).

### Security

- vite 8.3.8 (GHSA-p4f5-76q4-ffq7, critical: remote code execution through a development server reachable over the
  network): used only to develop, test and build, never shipped in the image or the browser bundle.

## [1.7.2] - 2026-12-16

A fix release for open notes: **Add checklist** / **Remove checklist** right after the checklist, and `Ctrl+S` that
also works after a click on an empty place of a window; with a build-time dependency fix. Nothing changes for an
installation: no migration, `.env`, `compose.yaml` and the backup format stay as they are, so an upgrade and a
roll-back to 1.7.1 are the image tag alone ([usual steps](docs/guide/admin/install.md#3-upgrade)).

### Changed

- In an open note, **Add checklist** / **Remove checklist** stands right after the checklist, before the text (D-159).

### Fixed

- `Ctrl+S` (and `Ctrl+Enter`) saves an open note or another editor also after a click on an empty place of its window;
  before, the key did nothing there (D-159).

### Security

- semver 7.8.6 and 6.3.2 (GHSA-rfgr-cjwv-66j6, moderate): used only to lint and build, never shipped in the image or
  the browser bundle.

## [1.7.1] - 2026-12-14

A fix release: an icon of the installed app on an iPhone or iPad opens the page it was added on again. Nothing changes
for an installation: no migration, `.env`, `compose.yaml` and the backup format stay as they are, so an upgrade and a
roll-back to 1.7.0 are the image tag alone ([usual steps](docs/guide/admin/install.md#3-upgrade)).

### Fixed

- An icon of the installed app on an iPhone or iPad opens the page it was added on again, so one icon can open the
  calendar and another To-Do; the start page applies when the site's address is opened or on sign-in (D-158).

## [1.7.0] - 2026-12-13

New: checklist notes that behave as in Google Keep — on a card only the checkbox checks an item and its text opens the
note, the checklist comes first in an open note, and a tick there is saved at once with an undo — and a start page of
your choice (Calendar, To-Do, Kanban or the module opened last), which the app and its icon on a phone open. The
database gets one new migration that runs by itself on start. `.env`, `compose.yaml` and the backup format stay as they
are, so an upgrade is the image tag alone ([usual steps](docs/guide/admin/install.md#3-upgrade)). Going back to 1.6.2
needs the backup made before the upgrade together with the previous image
([roll back](docs/guide/admin/install.md#roll-back-an-upgrade)).

### Added

- A start page in Settings → Preferences: Calendar (the default), To-Do, Kanban or the module last opened on the
  device. The app and its icon on a phone open it; the same choice on every device. Migration 0047 adds one column
  ([D-157](docs/requirements/SRS.md)).

### Changed

- Checklist notes behave as in Google Keep: on a card only the checkbox checks an item, and a click on its text opens
  the note; in an open note the checklist comes before the text, and a tick is saved at once with an undo in its
  notification. The calendar and the boards keep Save
  ([D-156](docs/requirements/SRS.md)).

### Fixed

- A click on a notification (Undo, Retry) no longer closes the dialog that is open under it.

## [1.6.2] - 2026-12-12

A maintenance release: a build-time dependency fix and cleaner project documents. Nothing changes for an installation:
no migration, `.env`, `compose.yaml` and the backup format stay as they are, so an upgrade and a roll-back are the
image tag alone ([usual steps](docs/guide/admin/install.md#3-upgrade)).

### Security

- minimatch 11.0.10 (GHSA-3924-r96c-gp9w, low): used only to lint and build, never shipped in the image or the
  browser bundle.

### Changed

- The project documents (backlog, requirements, decisions, comments) record each decision by its substance and date
  only; "maintainer" names the project's maintainer.

## [1.6.1] - 2026-12-07

A fix: a view switch made right after opening the page is no longer lost. Nothing changes for an installation: no
migration, `.env`, `compose.yaml` and the backup format stay as they are, so an upgrade and a roll-back are the image
tag alone ([usual steps](docs/guide/admin/install.md#3-upgrade)).

### Fixed

- A view switch (the time scale, the day's list or hours, the notes' grid or list, a hidden calendar) made right after
  opening or reloading the page, while the device was still sending an earlier one, could be lost and the earlier
  choice came back.

## [1.6.0] - 2026-12-06

New: **History** of changes, as in an image editor — the changes of the tab with their page and time, undone or redone
up to the one chosen — and `Ctrl+Z` that no longer undoes unseen a change made long ago or on another page. Nothing
changes for an installation: no migration, `.env`, `compose.yaml` and the backup format stay as they are, so an upgrade
is the image tag alone ([usual steps](docs/guide/admin/install.md#3-upgrade)). Going back to 1.5.0 is the previous
image tag.

### Added

- **History** of changes (account menu, `Alt+H`), as in an image editor: the changes of the tab, newest at the top, each
  with its page and time; a click undoes every change down to the chosen one, or redoes the undone ones up to it. The
  message of an undo has **Redo**.

### Changed

- `Ctrl+Z` no longer undoes unseen a change made more than 10 minutes ago or on another page: History opens at it and
  asks first.

## [1.5.0] - 2026-12-06

New: a subscription link for each calendar, so the calendar of a phone, its widgets and a watch show Haalendar's
events; and the installed app on phones — shortcuts on its icon, Share to Haalendar from other apps on Android, the
overdue count on the icon — with the page kept clear of the rounded corners of iPhone screens. The database gets one new
migration that runs by itself on start. `.env`, `compose.yaml` and the backup format stay as they are, so an upgrade is
the image tag alone ([usual steps](docs/guide/admin/install.md#3-upgrade)); a reverse proxy of your own should keep the
subscription addresses out of its access log ([configuration](docs/guide/admin/configuration.md#logs-and-metrics)).
Going back to 1.4.0 needs the backup made before the upgrade together with the previous image
([roll back](docs/guide/admin/install.md#roll-back-an-upgrade)).

### Added

- A subscription link for each calendar (**Subscription link…** in its menu): the calendar of a phone, its widgets and a
  watch show the calendar's events, read only — Subscribe on an iPhone, iPad or Mac, From URL in Google Calendar for
  Android. The link can be copied again, replaced or turned off; it holds the events of the last year and every
  repeating series. One new migration; nothing to change in `.env`.

- The installed app on a phone: a long press on its icon offers **New event**, **New note**, To-Do and Kanban;
  **Share to Haalendar** in other apps' Share menu on Android opens what was shared as a new note; the icon shows the
  number of overdue events while the overdue counter is on (where the system allows it: iPhone with notifications
  allowed, computers).

### Fixed

- On phones with rounded screens (iPhone) the rounded corners and the home indicator no longer cut the last rows of
  the page: the app keeps out of the screen's safe area at the sides and at the bottom.

## [1.4.0] - 2026-12-06

New: the interface, e-mails and reminders in Russian, Azerbaijani and Turkish besides English; pasting several lines
into a checklist; each installation tells its administrators about a new release; a faster sign-in page; and fixes,
among them a calendar that stayed dimmed and more of the app working offline. The database gets one new migration that
runs by itself on start. `.env` gets one optional setting, `HAALENDAR_UPDATE_CHECK` (on by default); `compose.yaml` and
the backup format stay as they are, so an upgrade is the image tag alone
([usual steps](docs/guide/admin/install.md#3-upgrade)). Going back to 1.3.0 needs the backup made before the upgrade
together with the previous image ([roll back](docs/guide/admin/install.md#roll-back-an-upgrade)).

### Added

- A Roadmap section in the README: the next release and what is being considered, without dates, with a link to
  the public backlog.
- A "Question" issue form: questions on installing, setting up or using Haalendar have a place of their own
  (before, only a bug report or a feature request), named in the README's "Getting help" and in `SUPPORT.md`.
- Pasting several lines into a checklist item makes one item per line, in notes and in cards, as in Trello and
  Google Keep; list marks are left out, and `[x]` lines come in checked.
- The interface can speak several languages: before sign-in the browser's (or the one chosen under the sign-in
  card), after sign-in the language of your profile (Settings → Profile), which the e-mails and reminders use too.
  English, Russian, Azerbaijani and Turkish. The API accepts `locale` at sign-up.
- Each installation checks once a day for a new release and tells its administrators: a banner names the new version,
  links to what changed and to the upgrade steps, and can be closed until the next version; the admin page shows the
  running and the latest version and has **Check now**. A release with security fixes is marked, and its banner stays
  until the upgrade. The check sends one request and nothing about the installation; `HAALENDAR_UPDATE_CHECK=false`
  turns it off.

### Changed

- The sign-in page opens faster on a slow connection: it no longer loads the code of the app behind it (about a third
  less to download, about 0.3 s sooner on a slow mobile network). A page of the app starts loading its code at once.

### Fixed

- The calendar no longer stays dimmed when another day or period is chosen (the mini month, Today) while the
  details of an event are open: the card closes with its event.
- The trash works without a connection: it lists what the device keeps and restores it at once; the server gets the
  restore once the connection is back. Attachments and converting an item (event, note, card) still need a
  connection, and now say so instead of failing.
- The app works offline in more cases: on a network that is up but does not answer (a weak signal, Wi-Fi without
  internet) it no longer stays on a white screen but opens at once from the device; switching the day between list and
  hours, the time scale, hiding a calendar or a layer and the notes' grid or list now work without a connection — the
  choice stays on the device and reaches the server when the connection is back, instead of being put back with "Not
  saved"; and a start without the server keeps the user's settings (week start, hidden calendars and the rest).
- Pressing **Sign out** again while signing out no longer leaves an empty local database of the account on the
  device: one sign-out runs at a time and the button says "Signing out…".

## [1.3.0] - 2026-12-04

New: colour themes, a time scale of the hours, going to a far date, deleted items in the search and a search in the
trash, a reminder sound; and fixes, among them the update notice that the installed app showed at almost every start.
The database gets four new migrations that run by themselves on start; `.env`, `compose.yaml` and the backup format
stay as they are, so an upgrade is the image tag alone ([usual steps](docs/guide/admin/install.md#3-upgrade)). Going
back to 1.2.1 needs the backup made before the upgrade together with the previous image
([roll back](docs/guide/admin/install.md#roll-back-an-upgrade)).

### Added

- **Colour themes**: the main colour of the app can be teal (as before), blue, violet, pink, orange, red or graphite,
  in light and dark alike (Settings → Preferences, "Colour theme"; for every device).
- **Go to a far date**: the month's name in the small month opens the months of a year, and **Go to date** opens a
  typed or picked date (`G`), on a desktop and on a phone.
- **Deleted items in the search**: "Including deleted" among the search filters lists what is in the trash too, marked;
  choosing one restores it and opens it. The **trash** has a search field (`GET /trash?q=`).
- **Reminder sound**: a short sound when a reminder comes while Haalendar is open (on by default; Settings →
  Preferences, "Reminder sound"). The sound is "glass_004" of Kenney's Interface Sounds (CC0).
- **Time scale** of the hours in the week and the day on the hours, as in Outlook: 1 hour, 30 or 15 minutes a row, or
  the whole day fitted to the window; beside the views and in Settings → Preferences, for every device.

### Changed

- An event with a reminder shows a bell after its title. The icons of an event (repeats, reminder, description,
  attachments) now show in every view of the calendar: also in the day and the week on the hours, their all-day row
  and the month, smaller there.
- The number of overdue events under the small month of the calendar is off by default, also on existing accounts: past
  events stay without a warning, as in Outlook. Turn it on in Settings → Preferences, "Show the number of overdue
  events".
- While the details of an event are open, the event is framed and the other events are greyed out, in every view of
  the calendar, so you can see which event the details belong to.
- `?` lists every key that works where you are, also the keys of the checklist, of adding a card, of the text editor,
  of comments, of the image preview, of the mini calendar and of the search, and it opens over an open window too.

### Fixed

- The installed app (seen on an iPhone) no longer says **a new version is available** at almost every start when
  nothing changed on the server: a waiting service worker of the running version now takes over quietly.
- With many all-day events the open all-day row of the week and of the day on the hours no longer gives the calendar
  a third scroll bar.
- A comment you are typing on a card, new or a change, is no longer lost when the card closes: it waits on the device
  and is back in its box when you open the card again, also after a reload. Sending, saving, emptying the box or
  cancelling the change removes it.
- The sign-in page no longer logs an error in the browser console for a visitor who is not signed in. The app asks
  the new `GET /api/v1/auth/session`, which answers without a 401; `GET /api/v1/me` is unchanged.
- The job worker (reminders, data exports) starts again by itself within seconds when the database refuses
  connections for a moment, for example while PostgreSQL restarts, instead of stopping and waiting for Docker to
  restart its container.

## [1.2.1] - 2026-11-29

Fixes: the Today button after midnight, and a change of the secret key that broke two-factor sign-in and browser
notifications. The database gets one new migration that runs by itself on start; `.env` gets one optional setting,
needed only when the secret key is changed; `compose.yaml` and the backup format stay as they are. Upgrade with the
[usual steps](docs/guide/admin/install.md#3-upgrade). Going back to 1.2.0 needs the backup made before the upgrade
together with the previous image ([roll back](docs/guide/admin/install.md#roll-back-an-upgrade)).

### Fixed

- **Today** in the calendar is always active and brings the current date: after midnight it no longer stays grey on
  the day before, and a reload of today's calendar opens the current day, not the day it was opened on.
- The secret key can be changed without anyone noticing: keep the old key in the new optional setting
  `HAALENDAR_SECRET_KEY_PREVIOUS` for one start; `migrate` encrypts the two-factor secrets and the Web Push key again
  with the new one; then remove it ([Changing the secret key](docs/guide/admin/security.md#changing-the-secret-key)).
- After a change of `HAALENDAR_SECRET_KEY` without the old key, a sign-in with a two-factor code no longer fails with
  a server error: it asks for a recovery code, and two-factor sign-in can then be set up again (by administrators
  too). The installation gets a new Web Push key, and browser notifications are shown as off until they are turned on
  again.

## [1.2.0] - 2026-11-28

Due dates on notes and in the calendar, comments and history, converting an item to another kind, the command palette,
the day on the hours, swimlanes, and guides for users, operators and API clients. The database gets five new
migrations that run by themselves on start; nothing in `.env`, `compose.yaml` or the backup format changes, and the
REST API only grows (one field that was always empty is replaced, see Changed). Upgrade with the
[usual steps](docs/guide/admin/install.md#3-upgrade). Going back to 1.1.0 needs the backup made before the upgrade
together with the previous image ([roll back](docs/guide/admin/install.md#roll-back-an-upgrade)).

### Added

- **Due date of a note**, with an optional time, in the note editor; the note shows it with the Overdue and Due soon
  badges of the cards.
- **Due dates in the calendar**: the due dates of notes and of cards stand on their day, in the all-day row of the day
  and the week and in the month and the agenda; a click opens the note or the card. Each of the two layers is switched
  on and off under the calendars (Layers), for every device.
- **Comments on cards** (Markdown, written offline too, found by the search; a new comment tells the people assigned to
  the card) and **Activity**: the history of an event, a note or a card — who changed what and when —, on cards
  together with the comments ("Comments only" hides the changes). The history needs a connection.
- **Convert to…** makes an event a note or a card, a note an event or a card, a card an event or a note — the same
  item with its title, description, colour, priority, images, links and history; before converting it says what
  changes, and Undo brings everything back.
- **Command palette**: Ctrl+K (⌘K on a Mac) opens the search window with commands on top — go to a page, a board or
  today, create an event, a note, a list or a card, also with the words typed as its title.
- **The day on the hours**: List | Hours in the day view; Hours is the week's grid for one day with the current-time
  line. The all-day row of the week and of the day folds past three entries ("+N more").
- **Swimlanes** on a board: the cards grouped into rows by priority, assignee or label; a card dragged into another
  row takes its priority or assignee, and a card added in a row gets its value.
- **Guides** in [`docs/guide/`](docs/guide/README.md): a user guide with pictures and every keyboard shortcut (Help →
  Documentation opens it), an admin guide with every setting and its default, and the API reference written from the
  contract with an example of calling the API from a script.
- REST API: `GET /items/{id}/history`, `POST /items/{id}/convert`, comments through sync (`comment`), the settings
  `hidden_layers` and `day_layout`, and a note's `due_date` and `due_time`.

### Changed

- REST API: a note's `due_at`, which nothing ever set (always empty), is replaced by `due_date` and `due_time`.
- Accessibility is checked on every screen on a computer and on a touch phone; what it found is fixed: menus no longer
  hide the page from screen readers, buttons and rows on touch screens are at least 44 px, names of controls contain
  the words they show, and the text of another month's events keeps its contrast.
- The first page loads less JavaScript (within 300 KB, about 13 % less): the search window, the command palette, the
  formatting help and Convert to… load when they are first opened.
- The operations guide moved to the admin guide ([`docs/guide/admin/`](docs/guide/admin/README.md)); the old page
  points to it.

### Fixed

- The calendar header keeps one line, or breaks after the date, on every screen width: New event is never left alone
  on a line of its own.

## [1.1.0] - 2026-11-23

Search, its filters, personal labels for notes and a set of improvements to the calendar. The database gets three new
migrations that run by themselves on start; nothing in `.env`, `compose.yaml`, the backup format or the REST API
changes, and the data kept on devices stays as it is. Upgrade with the [usual steps](docs/operations/deployment.md#3-upgrade).
Going back to 1.0.1 needs the backup made before the upgrade together with the previous image
([roll back](docs/operations/deployment.md#roll-back-an-upgrade)).

### Added

- **Search.** A small search field in the header of Calendar, To-Do and Boards (on a phone in the top bar), or the
  `/` key, opens the search window over the dimmed page. Every word must begin a word of the title, place,
  description or checklist of an event, note or card, in any order, ignoring case and accents. Results come by module
  with the words marked; the arrow keys and Enter or a click open an event on its day with its card, a note, or a card
  on its board. A date typed as YYYY-MM-DD opens that day. It works offline, on what the device keeps.
- **Search filters** under the field: module, dates (today, this week, this month, the next 30 days or a range of
  one's own), calendar, colour, priority and label. Filters alone, without words, list what they match by day.
- **Personal labels for notes**: labels without a board, seen only by their user, on one's own notes and on notes
  shared with one; a Labels filter and Manage labels on the To-Do page.
- **Notes as a grid or a list**, and their own order: drag a note by its handle, or move it with Alt and the arrow
  keys. The choice is kept for every device.
- **Events of a day by time or by colour** (Settings → Events of a day). By colour follows the order of the earlier
  application.
- **Ctrl+S** (⌘S on a Mac) saves every editor, besides Ctrl+Enter; the browser's "Save page as" no longer opens while
  an editor is open.

### Changed

- With a mouse, the rows of a day and of the agenda are one compact line of about 30 px; touch screens keep larger
  rows.
- The calendar header starts with ‹ Today ›, so these buttons keep their place in every view and for every date. The
  clock, the week number and the day number are one framed group that is easy to read.
- Red, orange, yellow and brown are easier to tell apart: red is now crimson, brown chocolate, and an item's colour
  fill is stronger. Colour names do not change.

### Fixed

- With an event's card open, one click on another event opens that event's card at once, beside the cursor and inside
  the window.
- The page never shows a second scroll bar: a long day, agenda, week or month scrolls in its own box, and a notice above
  the calendar no longer pushes it below the window.

### Demo

- The demo stand has terms of use and a privacy section, linked from its banner
  ([demo guide](docs/operations/demo.md)).

## [1.0.1] - 2026-11-13

Fixes found in the acceptance test of 1.0.0 and a security update. The database and the data kept on devices do not
change: upgrade with the [usual steps](docs/operations/deployment.md#3-upgrade); going back to 1.0.0 needs only the
previous image, no restore.

### Fixed

- A password reset lifts a temporary sign-in lock, both by the link from the e-mail and by the one-time password an
  administrator gives. Before, the new password was refused until the lock ran out.
- A reset link that was used or has expired says so at once and offers a new one, instead of showing the form and
  failing on save (the page asks the new API operation `POST /api/v1/auth/password-reset/info`).
- The forms that set a password show a refused rule once, not as a hint and as an error together.
- After a card is added with Enter, the focus stays in the field, so the next title can be typed at once.
- On a phone the time-zone notice puts its buttons under the text at full width, and the selection hint names the long
  press instead of Ctrl+click (the board, where a long press does not select, shows no hint there).
- Ctrl+Z works in the event details card, also right after a colour was picked; other dialogs still undo nothing
  behind them.
- The repeat choice ("Only this occurrence", "This and following", "All occurrences") no longer cuts off a button.
- Dropping or picking a file that is not an image says so once, instead of ignoring it.
- The "?" overlay lists Alt with the arrow keys for moving a card and a checklist item; the checklist fields name these
  keys to screen readers and a move is announced.
- A calendar shared by another user is no longer marked "(default)"; its owner's name is shown next to it.
- Preferences changed on another device reach an open page without a reload; a Preferences form being edited keeps
  the edits and takes the other values.
- The box that shows or hides a calendar changes at once instead of waiting for the server, and goes back with a
  message if the change cannot be saved.
- A change made offline says what was done and that it is kept on this device, and offers Undo like an online one.

### Security

- No installation is listed by search engines any more: the app answers every request with
  `X-Robots-Tag: noindex, nofollow` and the page carries the same in a robots meta tag. Nothing to set; a reverse
  proxy adds nothing.
- An installation can name where security problems are reported: with `HAALENDAR_SECURITY_CONTACT` set to a `mailto:`
  or `https:` address the app serves `/.well-known/security.txt` (RFC 9116). Without it nothing changes.
- The image carries `opentelemetry-api` 1.45.2, a dependency of the web framework, which fixes CVE-2026-126360 (a
  denial of service through slow parsing of a `traceparent` header).
- The image carries `dnspython` 2.9.2, a dependency of the e-mail address check, which fixes CVE-2026-128089
  (excessive memory and CPU use). The app checks the form of an address only and makes no DNS queries for it.

## [1.0.0] - 2026-11-11

The first release of the new Haalendar: a self-hosted calendar, to-do list and kanban board for several users that
keeps working offline. It is a new application and replaces the earlier single-user calendar (Angular, PHP, SQLite),
which stays available under the tag [`legacy`](https://github.com/hasanfalizada/Haalendar/tree/legacy).

### Added

- **Calendar:** day, week, month and agenda views with ISO week numbers and an optional Week A/B label; several
  calendars with colours; priorities and an overdue counter; drag and drop to reschedule.
- **Repeating events:** every N days, weeks, months or years, on chosen weekdays, on the Nth or last weekday, until a
  date or N times; one occurrence, this and the following ones, or the whole series can be changed or deleted.
- **Reminders** for events, notes and cards: in the app and as Web Push, also with the browser closed.
- **ICS** import and export.
- **To-Do:** notes with Markdown and checklists; pin, colour, priority, archive.
- **Kanban:** boards, columns with work-in-progress limits, cards with due dates, labels, checklists and assignees;
  cards move by drag and drop, by touch or with the keyboard; filters by text, label, priority and due date.
- **Links** between events, notes and cards, and time blocking: drop a note or a card on the week to plan it.
- **Offline first:** an installable web app (PWA) that keeps changes on the device, syncs when the connection is back
  and lets the user settle a conflict field by field; changes reach the other open devices live.
- **Nothing is lost:** deleting moves to a trash with restore; undo and redo; a history of changes; the user's data as
  a ZIP export at any time.
- **Several users:** the first visit creates the administrator (with a setup token); invitations, roles and an admin
  panel; sharing of calendars, notes and boards with view or edit rights; each user's data kept apart by row-level
  security in the database.
- **Accounts:** e-mail verification, password reset, two-factor sign-in (TOTP with recovery codes), a list of the
  user's sessions, each user's own time zone.
- **Comfort:** image attachments, light and dark themes, keyboard shortcuts, multi-select with bulk actions, phone and
  touch support. The interface is in English, with every text ready for translation.
- **Installation:** one image for linux/amd64 and linux/arm64 at `ghcr.io/hasanfalizada/haalendar`, run with Docker
  Compose and PostgreSQL 18; a bundled Caddy obtains the HTTPS certificate, or the app runs behind your own reverse
  proxy. The image carries its SBOM and a signed build provenance.
- **Operating:** `backup.sh` and `restore.sh` (database, uploaded files and settings, also onto a new server),
  upgrades with automatic forward-only migrations, health endpoints, JSON logs, optional metrics at `/metrics`, an
  audit log, rate limits.
- **Demo mode** (`compose.demo.yaml`): one-click sign-in as a demo user and a reset to sample data every half hour.
- **Documentation:** [installation guide](docs/operations/deployment.md), [development guide](DEVELOPMENT.md),
  requirements, architecture decisions and the security baseline under [`docs/`](docs/README.md).
- **Licence:** Apache License 2.0.

### Removed

- The earlier application. Its data is not imported: version 1.0 starts empty and events are moved by hand.

### Known limitations

- No search yet.
- Attachments are images, stored on the server's disk.
- The minor findings of the acceptance test are open; they are listed in
  [the acceptance record](docs/requirements/uat.md#6-findings).

[Unreleased]: https://github.com/hasanfalizada/Haalendar/compare/v1.10.1...development
[1.10.1]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.10.1
[1.10.0]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.10.0
[1.9.1]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.9.1
[1.9.0]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.9.0
[1.8.1]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.8.1
[1.8.0]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.8.0
[1.7.3]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.7.3
[1.7.2]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.7.2
[1.7.1]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.7.1
[1.7.0]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.7.0
[1.6.2]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.6.2
[1.6.1]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.6.1
[1.6.0]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.6.0
[1.5.0]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.5.0
[1.4.0]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.4.0
[1.3.0]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.3.0
[1.2.1]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.2.1
[1.2.0]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.2.0
[1.1.0]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.1.0
[1.0.1]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.0.1
[1.0.0]: https://github.com/hasanfalizada/Haalendar/releases/tag/v1.0.0
