# Calendar

+++===+++ 2026-11-26 — Hasan Alizada — HAAL-153 (D-129, stage 2).

## Views

**Day**, **Week**, **Month** and **Agenda** at the top (keys `D`, `W`, `M`, `A`); the arrows or `←` `→` move by
one day, week, month or range, **Today** (`T`) always brings the current date, after midnight too. The day shows its events as a list, or as **Hours** with
**Day as**. The week and the day on the hours have a **Time scale** beside the views: 1 hour, 30 or 15 minutes a row
of the grid, or **Fit the day** to see the whole day without scrolling (also in [Settings](settings.md#preferences)).
When nothing stands at a set time, the hours are a shade darker and say so. An empty day or week has buttons at its
sides (at the bottom on a phone) to the nearest day before and after it that has something planned in the calendars and
layers you show.
The agenda lists the coming days (how many: [Settings](settings.md#preferences)). The address in the browser
keeps the view and the date, so a bookmark opens the same page; on today the address has no date, so a reload or a
bookmark opens the current day, and an open calendar moves on to the new day at midnight.

The sidebar (it can be hidden) has a small month with ISO week numbers to jump to any date: its month's name opens
the months of a year (‹ › change the year), and **Go to date** below opens a date typed or picked (`G` goes there; on a
phone both are behind the date at the top). It also has the number of **overdue
events** if you turned it on in [Settings](settings.md#preferences) (one-off events of past days and repeating series
that began before today; it is hidden at zero), your calendars and the **layers**. The header shows the time, the ISO week number, the day of the year and, if you turned
it on, the Week A/B label of the week ([Settings](settings.md#preferences)).

![A month in the dark theme](../../screenshots/calendar-month-dark.png)

## Events

**New event** (`N`, or from the command palette). An event has:

- a **title** (up to 150 characters) — when another event already has it, the app asks before saving and shows them;
- **all day**, or a start and an end time; it may last several days;
- **repeat** ([below](#repeating-events)), the **calendar**, **reminders** ([below](#reminders)), the **location**;
- a **description** with formatting ([Across the app](across-the-app.md#formatting)), images, the **colour** and the
  **priority**.

Times are in the time zone of your profile; an event made in another zone keeps it, and the editor says so.

![The editor of an event](images/event-editor.png)

Clicking an event opens its **details**: the time, place, calendar, colour (changed right there), links, the start of
the description (**more** shows all), when it was created and changed, and the actions **Edit** (`E`), **Move to next
day**, **Duplicate…** (`D`, a copy with its details and images on the date you choose), **Convert to…** a note or a
card, and **Delete** (`Del`). While the details are open, their event is framed and the other events are greyed out,
so you can see which one they belong to.

![The details of an event](images/event-details.png)

**Moving:** drag an event to another day or time with the mouse, or hold it with a finger and drag; `Esc` cancels.

**Several at once:** in the day's list, select events with their check boxes, `Ctrl`+click, `Shift`+click or
`Ctrl+A` (on a phone: press and hold), then change their colour or priority, move them to the next day or delete them
([Across the app](across-the-app.md#selecting-many)).

## Repeating events

**Repeat** offers every day, week, month or year, and **Custom…**: every N days, weeks (on chosen days of the week),
months (on the same day, the same weekday such as the second Tuesday, or the last day) or years, ending never, on a
date or after a number of occurrences. A repeating event lasts one day at most.

Changing, moving or deleting one occurrence asks what you mean:

| Choice | What happens |
|---|---|
| Only this occurrence | It becomes a separate event on its own date; the series skips that date |
| This and following | The series ends the day before; the rest becomes a new series with your change (or is deleted) |
| All occurrences | The whole series changes (or goes to the trash) |

A skipped or changed date can come back: undo, or restore it from the trash.

## Reminders

**Reminders** in the editor: at the start, minutes, hours, days or weeks before, or **Custom…**; for an all-day event,
on the day or some days before at a time you choose. Up to five. Reminders are yours alone: others who see a shared
event set their own.

A reminder appears in the app's notifications (the bell) and, if you turned them on, as a notification of the browser
even while Haalendar is closed ([Settings](settings.md#notifications)). One that could not be sent on time (the server
was off) comes late and says so. While Haalendar is open a new reminder also plays a short sound, unless you turned
it off ([Settings](settings.md#preferences)).

## Calendars

Everyone starts with **My calendar**; **New calendar** in the sidebar adds more. Each calendar's menu (`…`) has **Edit
name and color…**, **Share…**, **Make default** (new events go there), **Archive** (it is kept, read-only, under
**Archived**), **Delete…** (with its events, to the trash; the default calendar cannot be deleted), **Import .ics…**,
**Export .ics** and **Subscription link…**. The check box shows or hides a calendar.

**Shared with me** lists calendars others shared with you, read-only or editable; **Leave** removes one from your list.
Sharing: [Across the app](across-the-app.md#sharing).

**Import .ics…** adds the events of an iCalendar file (from Google Calendar, Outlook, Apple Calendar and others, up to
5 MB) to the calendar; importing the same file again skips the events already there, and what cannot be imported is
listed with the reason. The whole import can be undone. **Export .ics** downloads the calendar for another app.

### Calendars from elsewhere: subscribe by link

The link button beside **+** (**Subscribe to a calendar by link**) brings in a calendar kept somewhere else — Zoho, a
calendar server (Nextcloud, Fastmail…), a list of public holidays — by the link that service gives for subscribing (an
ICS or `webcal://` link with its secret inside; a link that needs a user name and password does not work). Give it a
name if you like (else the calendar's own name is used) and choose how often it is read again: every 15 minutes, every
hour, every 6 hours or once a day. Haalendar reads the link at once and makes a calendar of its own, marked
**· subscribed**; then it reads it again on its own, and the events changed, added and removed there follow here
(removed ones go to the trash). A calendar kept only on your computer, as Thunderbird's local calendars are, has no such
link: export it to an `.ics` file there and use **Import .ics…** instead.

- The events of a subscribed calendar are **read only**: change them where the calendar comes from. Your own
  reminders on them work; you can rename it, change its colour, hide it, archive it, delete it and share it — for
  viewing only.
- **Subscription settings…** in its menu shows where it comes from (the host only — the link itself is kept encrypted
  and never shown again), when it was last read and, if a read failed, why; there you change how often it is read,
  **Refresh now** (at most once a minute) and **Replace link…** when the service gives you a new one.
- After a failed read the calendar keeps its events and tries again later (in 15 minutes, then an hour, then every 6
  hours). The administrator of your Haalendar can turn subscribing off; on the public demo it is off.

### On your phone: the subscription link

**Subscription link…** gives a calendar a read-only address, so that the calendar of your phone, its widgets and your
watch show its events next to the others. Every calendar has its own link (a shared one too, for you alone), and you
can copy it again at any time.

- **iPhone, iPad, Mac, Outlook:** **Subscribe** in the dialog, or add the address as a calendar subscription.
- **Android:** open Google Calendar on a computer, **Other calendars → From URL**, and paste the address; the calendar
  then appears in Google Calendar on the phone.

The events there can be read, not changed: changes are made in Haalendar. The link holds the events of the last year and
every repeating series; calendar apps read it again on their own schedule, from an hour to about a day
(Google). Anyone who has the address sees the events: give it to nobody. **New link** replaces it (the previous address
stops at once), **Turn off** stops it; a link also stops when the calendar is deleted or no longer shared with you.

## Notes and cards in the calendar

**Layers** in the sidebar show the due dates of your notes and of your cards on the days they are due; clicking one
opens it. **Notes & cards** at the top opens a list of notes and cards to plan: drag one onto the week or the day
(or use **Schedule…**) to make an event for it, linked to it.
