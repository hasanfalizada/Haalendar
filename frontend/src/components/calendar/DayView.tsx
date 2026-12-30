// +++===+++ 2026-10-22 — Hasan Alizada — HAAL-060. Day view (FR-CAL-01, F-14, D-61): the events of the selected date
// from the local database (works offline, follows sync and live updates), in calendar.day_order.v1 order. A row shows
// the colour (bar and tint), "All day" or the time range in the viewer's zone and 12/24-hour setting, whether it
// continues from an earlier day or goes on, the title, the place and a repeat mark. Navigation between days is
// HAAL-061, the header HAAL-062, the details popover HAAL-064.
// +++===+++ 2026-10-22 — Hasan Alizada — HAAL-061. Navigation (FR-CAL-02..04, F-01..F-04, D-62): ‹ Today › in the header
// and the keys ← / → / T (D-42); the date stays in the URL and moving between days replaces the history entry (Back
// leaves the calendar instead of stepping through days). The mini month sits in a sidebar: inline and collapsible on
// desktops (remembered on this device), an overlay on tablets, a bottom sheet behind the date button on phones.
// +++===+++ 2026-10-23 — Hasan Alizada — HAAL-062. Header (FR-CAL-05, D-63): the date title ("Today" or the long date) is
// the page heading (the module name is read before it), with the weekday, the live clock and the ISO week of the
// selected date; on phones the title is the button that opens the mini month, clock and week on a second line.
// +++===+++ 2026-10-23 — Hasan Alizada — HAAL-065. Delete (FR-CAL-09, F-16/F-17, D-66): from the details card or with the
// Delete key on the focused row, after a confirmation whose focused button makes it Delete → Enter; a series goes as a
// whole (one occurrence: HAAL-067). Soft and offline through the local store; undo restores it, so does the trash. A
// calendar shared for viewing says so instead. The list has one Tab stop: ↑/↓, Home/End, Enter / E open the card.
// +++===+++ 2026-10-23 — Hasan Alizada — HAAL-067. A repeating event asks "only this occurrence or all?" (D-67) before
// Delete (this: the date leaves the series, undoable; all: the series goes to the trash) and before Edit (this: the
// editor works on a one-off copy of the date; all: the series).
// +++===+++ 2026-10-25 — Hasan Alizada — HAAL-068. The overdue counter sits under the mini month wherever it is shown
// (sidebar, tablet overlay, phone date sheet).
// +++===+++ 2026-10-25 — Hasan Alizada — HAAL-080. "Show" in the editor's duplicate warning goes to that event's day
// and opens its details card.
// +++===+++ 2026-10-28 — Hasan Alizada — HAAL-084. Move to next day (FR-CAL-20, D-73) from the details card and for a
// selection (FR-X-07, D-41): a checkbox per row, Ctrl/Cmd+click, Shift+click range, Ctrl/Cmd+A, Esc, long press on
// touch; a plain click still opens the card. The bar offers the move when every selected event is writable. Changing
// the day clears the selection.
// +++===+++ 2026-10-28 — Hasan Alizada — HAAL-087. Views Day and Week (FR-CAL-25, D-75): a switch in the header and the
// keys D / W; the view is in the URL (`?view=`) and remembered on this device for the next visit. In the week view
// ‹ › and ← / → move by a week, the title is the week's range, the Day Number is left out (it belongs to one day) and
// the content is the week grid (WeekView); the selection of the day list does not apply there.
// +++===+++ 2026-10-28 — Hasan Alizada — HAAL-088. Month view (FR-CAL-26, D-76): key M; ‹ › and ← / → move by a month
// keeping the day of month (the last day when the month is shorter); title "October 2026"; no Day Number; the content
// is the month grid (MonthView), whose days open the day view.
// +++===+++ 2026-10-28 — Hasan Alizada — HAAL-089. Agenda (FR-CAL-27, D-77): key A; the range is the selected date and
// the user's agenda days after it, ‹ › and ← / → move by that range; the title is the range; the content is the
// agenda list (AgendaView), whose day headings open the day view. A header short of room shows New event as an icon,
// so the four-view switch and range titles stay on one line (measured since HAAL-196).
// +++===+++ 2026-10-28 — Hasan Alizada — HAAL-090. Drag and drop in the week and month grids (FR-CAL-28, D-78): only
// events the user may change; a series first asks "only this occurrence or all?" (this and following: HAAL-093). The
// move is written like every event change and is one undo step; the notification names the new day and time.
// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-096. Duplicate (FR-CAL-34, D-84) from the details card: the dialog writes
// the copy, then the view goes to the copy's date with its card open.
// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-098. On touch, a swipe left / right over the content moves to the next /
// previous period in every view, like › / ‹ (FR-CAL-36, D-86).
// +++===+++ 2026-10-30 — Hasan Alizada — HAAL-124. Time blocking (FR-INT-04, D-99): in the day and week views "Notes &
// cards" opens a panel (beside the content from tablets on, remembered on this device; a bottom sheet on phones). In
// the week a note or card dropped on a time column or the all-day row becomes an event at once (one undo step, its card
// opens); in the day list, which has no hours, a drop and "Schedule…" open the event editor for it, linked on Save.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  List,
  PanelLeft,
  Plus,
  StickyNote,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { Color, Priority, Settings } from "@/api/generated/types.gen";
import { setSettingChoice } from "@/api/settingChoice";
import { useSettings } from "@/api/settings";
import { meQuery } from "@/api/session";
import { runWrite } from "@/api/write";
import { Button } from "@/components/ui/button";
import { runItemBulk } from "@/components/shared/itemBulk";
import { type BarAction, BulkBar } from "@/components/ui/bulk-bar";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { SearchField } from "@/components/search/SearchField";
import { addDays, todayIn, useDisplayTimeZone } from "@/lib/datetime";
import { nearestBusyDays } from "@/lib/busyDays";
import { useToday } from "@/lib/useToday";
import { type DayEntry, clockText, dateTitle, dayLabel, entriesOn, entriesOnDays, weekdayName } from "@/lib/dayView";
import { notify } from "@/lib/notify";
import { itemColorClasses } from "@/lib/palette";
import { useShortcut } from "@/lib/shortcuts";
import { planSplit, splitsWhole } from "@/lib/seriesSplit";
import { batchStep, newStep } from "@/lib/undo";
import { useEventMarks } from "@/lib/eventRow";
import { useListNavigation } from "@/lib/useListNavigation";
import { DESKTOP_UP, TABLET_UP, useMediaQuery } from "@/lib/useMediaQuery";
import { type Selection, useSelection } from "@/lib/useSelection";
import { useSwipe } from "@/lib/useSwipe";
import { cn } from "@/lib/utils";
import { useFitLevel } from "@/lib/useFitLevel";
import { CALENDAR_VIEWS, type CalendarViewKind, storeView } from "@/lib/calendarView";
import { agendaDays } from "@/lib/agendaView";
import { type DueEntry, duesOnDays } from "@/lib/dueLayers";
import { type DropTarget, type EventTimes, droppedTimes, planDrop, seriesMovable } from "@/lib/eventDrag";
import { addMonths, monthOf, sameDayIn } from "@/lib/monthGrid";
import { monthTitle, monthWeeks } from "@/lib/monthView";
import { TIME_SCALES, type TimeScale, weekDays, rangeTitle } from "@/lib/weekView";
import type { EventForm } from "@/lib/eventForm";
import { blockForm, suggestedStart } from "@/lib/timeBlock";
import { isOpenAt, type OpenDetails, openLook } from "@/lib/openDetails";
import { localKeys, localRows, mutate } from "@/sync";

import { DayNumberLabel, IsoWeekLabel, LiveClock, WeekAbBadge } from "./HeaderInfo";
import { AgendaList } from "./AgendaView";
import { NearestDays } from "./NearestDays";
import { MonthGrid } from "./MonthView";
import { WeekGrid } from "./WeekView";
import { DetailsPopover } from "./DetailsPopover";
import { DropArea } from "./DropArea";
import { CalendarDnd } from "./EventDrag";
import { TimeBlockPanel } from "./TimeBlockPanel";
import { blockItem, sourceTitle } from "./timeBlockWrites";
import type { DragData } from "./EventButton";
import { EventDetails } from "./EventDetails";
import { EventRowBody } from "./EventRow";
import { EventEditor } from "./EventEditor";
import { CalendarList } from "./CalendarList";
import { ConvertDialog } from "@/components/convert/ConvertDialogLazy";

import { DuplicateDialog } from "./DuplicateDialog";
import { MiniMonth } from "./MiniMonth";
import { moveToNextDay, planSteps, runMoves, writePlan } from "./moveNextDay";
import { OccurrenceChoice, type OccurrenceScope } from "./OccurrenceChoice";
import { OverdueCounter } from "./OverdueCounter";
import { DueChip } from "./DueChip";
import { useCalendars } from "./useCalendars";

const SIDEBAR_KEY = "haalendar.calendar.sidebar";
function ViewSwitch({ view, onChange }: { view: CalendarViewKind; onChange: (view: CalendarViewKind) => void }) {
  const { t } = useTranslation();
  // +++===+++ 2026-11-26 18:50 +04 — Hasan Alizada — HAAL-143 (INP, D-128). The chosen view is shown at once and the
  // calendar changes after that frame is painted: drawing a week or a month took up to 280 ms on a slow phone before
  // anything answered the tap.
  // The choice holds while the view it was made from is still shown.
  const [chosen, setChosen] = useState<{ option: CalendarViewKind; from: CalendarViewKind } | null>(null);
  const shown = chosen?.from === view ? chosen.option : view;
  const choose = (option: CalendarViewKind) => {
    if (option === shown) return;
    setChosen({ option, from: view });
    requestAnimationFrame(() => {
      setTimeout(() => {
        onChange(option);
      }, 0);
    });
  };
  return (
    <div
      role="radiogroup"
      aria-label={t("calendar.views.label")}
      className="inline-flex overflow-hidden rounded-sm border border-line"
    >
      {CALENDAR_VIEWS.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={option === shown}
          onClick={() => {
            choose(option);
          }}
          className={cn(
            // HAAL-143 (D-127): 44 px wide on touch even as a single letter.
            "h-11 min-w-11 border-r border-line px-3 text-[13px] last:border-r-0 md:px-2.5 pointer-fine:md:h-8 pointer-fine:md:min-w-0",
            option === shown ? "bg-primary-tint font-semibold text-primary" : "hover:bg-surface",
          )}
          // +++===+++ 2026-11-25 18:27 +04 — Hasan Alizada — HAAL-196. A header short of room even on two lines shows
          // the first letter; the name stays for screen readers and on hover.
          title={t(`calendar.views.${option}`)}
        >
          <span className="group-data-[fold-5]/header:sr-only">{t(`calendar.views.${option}`)}</span>
          <span aria-hidden className="hidden group-data-[fold-5]/header:inline">
            {t(`calendar.views.${option}`).charAt(0)}
          </span>
        </button>
      ))}
    </div>
  );
}

type DayLayout = Settings["day_layout"];

const DAY_LAYOUTS = [
  { value: "list", Icon: List },
  { value: "hours", Icon: Clock },
] as const satisfies readonly { value: DayLayout; Icon: typeof List }[];

// +++===+++ 2026-11-25 11:40 +04 — Hasan Alizada — HAAL-195. The day view as a list (the legacy day list) or as hours (the week's grid for one day), the user
// setting `day_layout` for every device (D-124).
function DayLayoutSwitch({ layout, onChange }: { layout: DayLayout; onChange: (layout: DayLayout) => void }) {
  const { t } = useTranslation();
  return (
    <div
      role="radiogroup"
      aria-label={t("calendar.views.layout")}
      className="inline-flex overflow-hidden rounded-sm border border-line"
    >
      {DAY_LAYOUTS.map(({ value, Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={value === layout}
          aria-label={t(`calendar.views.${value}`)}
          title={t(`calendar.views.${value}`)}
          onClick={() => {
            if (value !== layout) onChange(value);
          }}
          className={cn(
            "grid h-11 w-11 place-items-center border-r border-line last:border-r-0 pointer-fine:md:h-8 pointer-fine:md:w-8",
            value === layout ? "bg-primary-tint text-primary" : "hover:bg-surface",
          )}
        >
          <Icon className="size-4" aria-hidden />
        </button>
      ))}
    </div>
  );
}

// +++===+++ 2026-12-03 — Hasan Alizada — HAAL-211. The scale of the hour grid beside the views (D-138): a plain select,
// short on any header, the phone's own picker on a phone; the same setting as in Settings → Preferences.
function TimeScaleSelect({ scale, onChange }: { scale: TimeScale; onChange: (scale: TimeScale) => void }) {
  const { t } = useTranslation();
  return (
    <select
      aria-label={t("calendar.views.scale")}
      title={t("calendar.views.scale")}
      value={scale}
      onChange={(e) => {
        onChange(e.target.value as TimeScale);
      }}
      className="h-11 rounded-sm border border-line bg-bg px-1.5 text-[13px] pointer-fine:md:h-8"
    >
      {TIME_SCALES.map((value) => (
        <option key={value} value={value}>
          {t(`calendar.views.scales.${value}`)}
        </option>
      ))}
    </select>
  );
}

const PANEL_KEY = "haalendar.calendar.timeBlock";

function storedPanelOpen(): boolean {
  try {
    return window.localStorage.getItem(PANEL_KEY) === "open";
  } catch {
    return false;
  }
}

function storePanelOpen(open: boolean): void {
  try {
    window.localStorage.setItem(PANEL_KEY, open ? "open" : "closed");
  } catch {
    // Blocked storage: the panel's state lasts for this page only.
  }
}

/** Minutes after midnight now in `timeZone`. */
function minutesNow(timeZone: string): number {
  const [h = 0, m = 0] = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  })
    .format(new Date())
    .split(":")
    .map(Number);
  return h * 60 + m;
}

function storedSidebarOpen(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) !== "collapsed";
  } catch {
    return true;
  }
}

function storeSidebarOpen(open: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_KEY, open ? "open" : "collapsed");
  } catch {
    // Private mode or blocked storage: the choice lasts for this page only.
  }
}

interface DayListProps {
  /** The signed-in user (local database of attachments). */
  user: string | undefined;
  date: string;
  entries: DayEntry[];
  /** The due dates of notes and cards on the date (layers, D-122). */
  dues: readonly DueEntry[];
  /** The open card. */
  open: OpenDetails | null;
  onOpen: (entry: DayEntry, place: string) => void;
  onClose: (entry: DayEntry, place: string) => void;
  /** Details next to the row (popover); false on phones, where the page shows them in a sheet. */
  inPopover: boolean;
  details: (entry: DayEntry) => ReactNode;
  /** The calendar's area the card stays inside. */
  boundary: Element | null;
  /** Delete key on a row. */
  onDelete: (entry: DayEntry) => void;
  selection: Selection;
  // +++===+++ 2026-11-07 — Hasan Alizada — HAAL-145 (UAT finding F6). Every selected event may be changed: the bar offers
  // delete, colour, priority and the move (FR-X-07); the Delete key deletes the selection, not only the focused row.
  canChangeSelected: boolean;
  busy: boolean;
  onBulk: (action: BarAction, value?: Color | Priority) => void;
  /** An empty day: the way to the nearest days with something planned (HAAL-281). */
  nearest: ReactNode;
}

// +++===+++ 2026-10-23 — Hasan Alizada — HAAL-064. A row opens the details card (click, tap, Enter / Space, right-click
// without the browser's menu): as a popover next to the row, or — on phones — in the page's sheet.
// +++===+++ 2026-10-28 — Hasan Alizada — HAAL-083, D-72 / HAAL-089. Attachment counts and the row's inside are shared
// with the agenda (lib/eventRow, EventRow).
function DayList({
  user,
  date,
  entries,
  dues,
  open,
  onOpen,
  onClose,
  inPopover,
  details,
  boundary,
  onDelete,
  selection,
  canChangeSelected,
  busy,
  onBulk,
  nearest,
}: DayListProps) {
  const { t, i18n } = useTranslation();
  // A long press on touch selects; the context menu it also raises must not open the card.
  const pointer = useRef("mouse");
  const label = dayLabel(date, i18n.language);
  const eventMarks = useEventMarks(user);
  const byKey = (key: string | undefined) => entries.find((entry) => entry.key === key);
  const navigation = useListNavigation(
    entries.map((entry) => entry.key),
    selection,
    {
      openLabel: "calendar.day.openDetails",
      deleteLabel: "shortcuts.listDeleteFocused",
      onOpen: (key) => {
        const entry = byKey(key);
        if (entry) onOpen(entry, date);
      },
      onDelete: (keys) => {
        if (keys.length > 1 || selection.count > 0) {
          onBulk("delete");
          return;
        }
        const entry = byKey(keys[0]);
        if (entry) onDelete(entry);
      },
    },
  );
  // +++===+++ 2026-11-24 11:00 +04 — Hasan Alizada — HAAL-121. The due dates above the events, a list of their own: not selected, not moved.
  const dueList =
    dues.length > 0 ? (
      <ul
        aria-label={t("calendar.due.listLabel", { date: label })}
        className="flex flex-col gap-1.5 px-3 pt-3 pointer-fine:md:gap-0.5 md:px-4 md:pt-4"
      >
        {dues.map((due) => (
          <li key={due.key}>
            <DueChip entry={due} variant="row" />
          </li>
        ))}
      </ul>
    ) : null;
  if (entries.length === 0 && dues.length > 0) return dueList;
  if (entries.length === 0) {
    return (
      <div className="relative grid h-full place-items-center p-6 text-center">
        <div className="flex max-w-sm flex-col items-center gap-2">
          <div className="grid size-12 place-items-center rounded-md bg-primary-tint text-primary">
            <CalendarDays className="size-6" aria-hidden />
          </div>
          <h2 className="text-[15px] font-semibold">{t("calendar.day.emptyTitle")}</h2>
          <p className="text-muted">{t("calendar.day.emptyBody")}</p>
        </div>
        {nearest}
      </div>
    );
  }
  return (
    <>
      {dueList}
      <BulkBar
        selection={selection}
        total={entries.length}
        actions={canChangeSelected ? ["set_color", "set_priority", "move_next_day", "delete"] : []}
        busy={busy}
        onAction={onBulk}
        className="px-3 md:px-4"
      />
      <ol
        aria-label={t("calendar.day.listLabel", { date: label })}
        // +++===+++ 2026-11-18 21:44 +04 — Hasan Alizada — HAAL-186. Compact rows with a mouse from 768 px, as the
        // base components (D-53): about 30 px an event, as in the legacy calendar; 44 px on touch.
        className="flex flex-col gap-1.5 p-3 pointer-fine:md:gap-0.5 md:p-4"
        {...navigation.listProps}
      >
        {entries.map((entry) => {
          // The row's name stays "Details of <title>"; what the icons show is its accessible description (D-72).
          const marks = eventMarks(entry);
          const { flags } = marks;
          const flagsId = `day-row-flags-${entry.key}`;
          const selected = selection.isSelected(entry.key);
          const selectProps = selection.rowProps(
            entry.key,
            inPopover
              ? undefined
              : () => {
                  onOpen(entry, date);
                },
          );
          const row = (
            <button
              type="button"
              {...navigation.itemProps(entry.key)}
              {...selectProps}
              onPointerDown={(event) => {
                pointer.current = event.pointerType;
                selectProps.onPointerDown(event);
              }}
              aria-label={t("calendar.day.details", { title: entry.title || t("calendar.day.noTitle") })}
              aria-describedby={flags.length > 0 ? flagsId : undefined}
              aria-haspopup="dialog"
              aria-expanded={isOpenAt(open, entry.key, date)}
              onContextMenu={(event) => {
                event.preventDefault();
                if (pointer.current !== "touch") onOpen(entry, date);
              }}
              className="flex min-h-11 min-w-0 flex-1 items-start gap-3 rounded-sm py-2 pr-3 pl-1 text-left outline-none select-none focus-visible:ring-2 focus-visible:ring-primary pointer-fine:md:min-h-7 pointer-fine:md:py-1"
            >
              <EventRowBody entry={entry} marks={marks} flagsId={flagsId} />
            </button>
          );
          return (
            <li
              key={entry.key}
              className={cn(
                "flex items-start rounded-sm text-[13px]",
                itemColorClasses(entry.color),
                openLook(open, entry.key, date),
                selected && "ring-2 ring-primary",
              )}
            >
              {/* +++===+++ 2026-11-26 12:40 +04 — Hasan Alizada — HAAL-143 (WCAG 2.5.8, D-127). 4 px between the 16 px box
                  and the row, so a 24 px circle around the box touches no other target. */}
              <input
                type="checkbox"
                className="mt-2.5 mr-1 ml-3 size-4 shrink-0 pointer-fine:md:mt-1.5"
                aria-label={t("calendar.day.select", { title: entry.title || t("calendar.day.noTitle") })}
                checked={selected}
                // A prevented click on a controlled checkbox leaves the box drawn in its old state; Shift comes from
                // the click that changed it.
                onChange={(event) => {
                  selection.toggle(entry.key, { range: (event.nativeEvent as MouseEvent).shiftKey });
                }}
              />
              {inPopover ? (
                <DetailsPopover
                  open={isOpenAt(open, entry.key, date)}
                  onOpenChange={(next) => {
                    if (next) onOpen(entry, date);
                    else onClose(entry, date);
                  }}
                  anotherOpen={open !== null}
                  side="bottom"
                  boundary={boundary}
                  content={() => details(entry)}
                >
                  {row}
                </DetailsPopover>
              ) : (
                row
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}

export function DayView({
  date,
  view = "day",
  focusEvent,
  createEvent,
}: {
  date: string;
  view?: CalendarViewKind;
  /** HAAL-091: an event whose details card opens once it is among the date's events (then leaves the URL). */
  focusEvent?: string;
  /** HAAL-123: the editor of a new event opens with this title ("" none), then the request leaves the URL. */
  createEvent?: string;
}) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const router = useRouter();
  const viewerTz = useDisplayTimeZone();
  const {
    week_start: weekStart,
    agenda_days: agendaLength,
    time_format: timeFormat,
    default_color: defaultColor,
    day_order: dayOrderBy,
    day_layout: dayLayout,
    time_scale: timeScale,
  } = useSettings();
  const client = useQueryClient();
  const desktop = useMediaQuery(DESKTOP_UP);
  const tablet = useMediaQuery(TABLET_UP);
  const headerRef = useRef<HTMLDivElement>(null);
  // 1: Notes & cards as an icon, 2: New event as an icon too, 3: a shorter search field, 4: search as the magnifier,
  // 5: the views by their first letter. Past level 4 the header takes two lines, ‹ Today › and the date on the first,
  // the second folding again from nothing; level 5 only ever on that second line (HAAL-196).
  useFitLevel(headerRef, 5, { enabled: tablet, oneLine: 4 });
  const { data: me } = useQuery(meQuery);
  const user = me?.id;
  const { data: allRows = [], isSuccess: loaded } = useQuery({
    queryKey: [...localKeys.table("item"), user ?? ""],
    queryFn: () => (user ? localRows(user, "item") : Promise.resolve([])),
    enabled: Boolean(user),
  });
  // +++===+++ 2026-10-29 — Hasan Alizada — HAAL-094. The views show only events of calendars that are neither archived
  // nor hidden by the user (D-82); the overdue counter follows them.
  const calendars = useCalendars(user);
  const { shown } = calendars;
  const rows = useMemo(() => allRows.filter((row) => shown(row.container_id)), [allRows, shown]);
  // +++===+++ 2026-11-24 11:00 +04 — Hasan Alizada — HAAL-121. The layers of due dates (D-122): notes and cards on given days, the boards to tell live cards.
  const { data: boardRows = [] } = useQuery({
    queryKey: [...localKeys.table("board"), user ?? ""],
    queryFn: () => (user ? localRows(user, "board") : Promise.resolve([])),
    enabled: Boolean(user),
  });
  const { hiddenLayers } = calendars;
  const duesOn = useCallback(
    (list: readonly string[]) => duesOnDays(allRows, boardRows, list, hiddenLayers),
    [allRows, boardRows, hiddenLayers],
  );
  const dayDues = useMemo(() => duesOn([date]).get(date) ?? [], [duesOn, date]);
  // +++===+++ 2026-11-18 16:37 +04 — Hasan Alizada — HAAL-185. In the order the user chose (D-111).
  const entries = useMemo(() => entriesOn(rows, date, viewerTz, dayOrderBy), [rows, date, viewerTz, dayOrderBy]);
  const today = useToday(viewerTz);
  const label = dayLabel(date, i18n.language);
  const week = view === "week";
  const month = view === "month";
  const agenda = view === "agenda";
  // HAAL-195: the day on the hours (D-124).
  const hours = view === "day" && dayLayout === "hours";
  const oneDay = useMemo(() => [date], [date]);
  const days = useMemo(() => weekDays(date, weekStart), [date, weekStart]);
  const weeks = useMemo(() => monthWeeks(monthOf(date), weekStart), [date, weekStart]);
  const agendaRange = useMemo(() => agendaDays(date, agendaLength), [date, agendaLength]);
  // On a phone the week and the agenda name their months short, so the date fits next to ‹ Today › (HAAL-187).
  const title = week
    ? rangeTitle(days, i18n.language, !tablet)
    : month
      ? monthTitle(monthOf(date), i18n.language)
      : agenda
        ? rangeTitle(agendaRange, i18n.language, !tablet)
        : dateTitle(date, today, i18n.language, t("calendar.header.today"));
  const weekday = view === "day" ? weekdayName(date, i18n.language) : null;
  /** The date one period (day, week, month or agenda range) before or after `from`. */
  const shift = (from: string, direction: 1 | -1) =>
    month
      ? sameDayIn(from, addMonths(monthOf(from), direction))
      : addDays(from, direction * (week ? 7 : agenda ? agendaLength : 1));
  const navLabel = (direction: "previous" | "next") =>
    week
      ? (`calendar.nav.${direction}Week` as const)
      : month
        ? (`calendar.nav.${direction}Month` as const)
        : agenda
          ? (`calendar.nav.${direction}Range` as const)
          : (`calendar.nav.${direction}Day` as const);

  const [pinned, setPinned] = useState(storedSidebarOpen);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  // +++===+++ 2026-10-23 — Hasan Alizada — HAAL-063. The open editor: a new event (null) or the event row to edit.
  const [editing, setEditing] = useState<{
    event: Record<string, unknown> | null;
    occurrence?: string;
    following?: boolean;
    // +++===+++ 2026-10-30 — Hasan Alizada — HAAL-124. "Schedule…" of a note or card: its day, values and the item.
    date?: string;
    prefill?: Partial<EventForm>;
    linkTo?: string;
  } | null>(null);
  const [panelOpen, setPanelOpen] = useState(storedPanelOpen);
  // On phones the panel is a sheet over the page: opened by the button each time, never remembered.
  const [sheetOpen, setSheetOpen] = useState(false);
  // +++===+++ 2026-10-23 — Hasan Alizada — HAAL-064. The entry whose details card is open.
  // +++===+++ 2026-11-19 10:05 +04 — Hasan Alizada — HAAL-189. With the day it was opened on (an event over several days
  // is shown on each); a card closes only itself, so another event's card opens with the same click.
  // The calendar's area below the header: a details card stays inside it (HAAL-189).
  const [area, setArea] = useState<HTMLDivElement | null>(null);
  const [opened, setOpened] = useState<{ entry: DayEntry; place: string | null; seen?: boolean } | null>(null);
  // +++===+++ 2026-12-05 17:30 +04 — Hasan Alizada — HAAL-237. A card lives only while its event is on the screen: a
  // click on another day, a hidden calendar or an event deleted elsewhere took the card away with its event but left
  // it "open", and every other event stayed dimmed until Esc. Now the card counts as closed once its event is not
  // among the shown days' events, and the state is cleared so it does not come back with the day. A card opened for an
  // event on its way to the screen (Show in the duplicate warning moves to its day) waits until the event is shown.
  const onScreen = useMemo(
    () => (agenda ? agendaRange : month ? weeks.flat() : week ? days : oneDay),
    [agenda, agendaRange, month, weeks, week, days, oneDay],
  );
  const stillShown = useMemo(
    () =>
      opened === null ||
      onScreen.some(
        (day) =>
          (opened.place === null || opened.place === day) &&
          entriesOn(rows, day, viewerTz).some((entry) => entry.key === opened.entry.key),
      ),
    [opened, onScreen, rows, viewerTz],
  );
  // Set while rendering, as React advises for state that follows other state (no extra pass through an effect).
  if (opened && stillShown && !opened.seen) setOpened({ ...opened, seen: true });
  if (opened?.seen && !stillShown) setOpened(null);
  const details = stillShown ? (opened?.entry ?? null) : null;
  const openAt: OpenDetails | null = opened && stillShown ? { key: opened.entry.key, place: opened.place } : null;
  const setDetails = (entry: DayEntry | null, place: string | null = null) => {
    setOpened(entry ? { entry, place } : null);
  };
  const closeDetails = (entry: DayEntry, place: string) => {
    setOpened((current) =>
      current && isOpenAt({ key: current.entry.key, place: current.place }, entry.key, place) ? null : current,
    );
  };
  // +++===+++ 2026-10-29 — Hasan Alizada — HAAL-096. The event (and its shown date) being duplicated.
  const [duplicating, setDuplicating] = useState<{ row: Record<string, unknown>; occurrence: string } | null>(null);
  const [converting, setConverting] = useState<Record<string, unknown> | null>(null);
  // +++===+++ 2026-10-23 — Hasan Alizada — HAAL-065. The event waiting for the delete confirmation.
  const [deleting, setDeleting] = useState<Record<string, unknown> | null>(null);
  // +++===+++ 2026-10-23 — Hasan Alizada — HAAL-067. The "this occurrence or all?" question waiting for an answer.
  const [choice, setChoice] = useState<{
    kind: "delete" | "edit" | "move";
    row: Record<string, unknown>;
    date: string;
    /** move: where the dropped occurrence lands. */
    drop?: { next: EventTimes; target: DropTarget };
  } | null>(null);
  const onlyThis =
    choice?.kind === "move" && choice.drop !== undefined && !seriesMovable(choice.row, choice.date, choice.drop.next);
  // After the confirmation closes the focus returns to the list — once a deleted row has left it ("" = cancelled).
  const refocus = useRef<string | null>(null);
  const titleOf = (row: Record<string, unknown>) =>
    typeof row.title === "string" && row.title !== "" ? row.title : t("calendar.day.noTitle");
  const requestDelete = (row: Record<string, unknown>, date: string) => {
    if (!calendars.canWrite(row.container_id)) {
      notify.info(t("calendar.delete.viewOnly"));
      return;
    }
    setDetails(null);
    if (row.rrule) setChoice({ kind: "delete", row, date });
    else setDeleting(row);
  };
  const requestEdit = (row: Record<string, unknown>, date: string) => {
    setDetails(null);
    if (row.rrule) setChoice({ kind: "edit", row, date });
    else setEditing({ event: row });
  };
  async function excludeOccurrence(row: Record<string, unknown>, date: string): Promise<boolean> {
    if (!user) return false;
    const id = String(row.id);
    const values = { title: titleOf(row), date: dayLabel(date, i18n.language) };
    const result = await runWrite({
      name: "occurrence_delete",
      run: () => mutate(user, { entity_type: "item", entity_id: id, op: "exclude", data: { occurrence_date: date } }),
      success: t("calendar.occurrence.deleted", values),
      undo: () => newStep("event.exclude", { key: "undo.labels.occurrenceDeleted", values }, { user, id, date }),
    });
    return result.ok;
  }
  // +++===+++ 2026-10-29 — Hasan Alizada — HAAL-093. "This and following" (FR-CAL-31, D-81): delete ends the series the
  // day before (an edit of its rule, not a trash entry); edit opens the editor on the later part; a drop moves it. At
  // the series' first remaining occurrence it means all occurrences.
  async function deleteFollowing(row: Record<string, unknown>, date: string): Promise<boolean> {
    if (!user) return false;
    const title = titleOf(row);
    const values = { title, date: dayLabel(date, i18n.language) };
    const plan = planSplit(row, date, null);
    const result = await runWrite({
      name: "series_end",
      run: () => writePlan(user, plan, ""),
      retry: false,
      success: t("calendar.occurrence.followingDeleted", values),
      undo: () => batchStep({ key: "undo.labels.followingDeleted", values }, planSteps(user, plan, "", title)),
    });
    return result.ok;
  }
  async function answer(chosen: OccurrenceScope) {
    if (!choice) return;
    const { kind, row, date, drop } = choice;
    const scope = chosen === "following" && splitsWhole(row, date) ? "all" : chosen;
    if (kind === "move") {
      setChoice(null);
      if (drop) await applyDrop(row, date, drop.next, drop.target, scope);
      return;
    }
    if (kind === "edit") {
      setChoice(null);
      setEditing(scope === "all" ? { event: row } : { event: row, occurrence: date, following: scope === "following" });
      return;
    }
    const ok =
      scope === "this"
        ? await excludeOccurrence(row, date)
        : scope === "following"
          ? await deleteFollowing(row, date)
          : await deleteEvent(row);
    if (ok) {
      refocus.current = String(row.id);
      setChoice(null);
    }
  }
  async function applyDrop(
    row: Record<string, unknown>,
    occurrence: string,
    next: EventTimes,
    target: DropTarget,
    scope: OccurrenceScope,
  ): Promise<void> {
    if (!user) return;
    const title = titleOf(row);
    const day = dayLabel(target.day, i18n.language);
    const where =
      target.minutes === undefined
        ? day
        : t("calendar.drag.at", {
            day,
            time: clockText(
              `${String(Math.floor(target.minutes / 60)).padStart(2, "0")}:${String(target.minutes % 60).padStart(2, "0")}`,
              i18n.language,
              timeFormat,
            ),
          });
    await runMoves(
      user,
      [{ plan: planDrop(row, occurrence, next, scope), title }],
      t("calendar.drag.moved", { title, where }),
      { key: "undo.labels.eventMovedTo", values: { title, where } },
    );
  }
  function dropEvent(data: DragData, target: DropTarget) {
    const row = rowOf(data.entry);
    if (!row || !calendars.canWrite(row.container_id)) return;
    const occurrence = occurrenceOf(data.entry);
    const next = droppedTimes(row, occurrence, data.day, target, viewerTz);
    if (!next) return;
    // +++===+++ 2026-10-29 — Hasan Alizada — HAAL-092. A series whose rule names its days only moves this occurrence
    // to another day (the dialog then offers no "all occurrences", see onlyThis).
    if (row.rrule) setChoice({ kind: "move", row, date: occurrence, drop: { next, target } });
    else void applyDrop(row, occurrence, next, target, "this");
  }
  const canDrag = (entry: DayEntry) => calendars.canWrite(rowOf(entry)?.container_id);

  // +++===+++ 2026-10-30 — Hasan Alizada — HAAL-124. Time blocking (D-99).
  const timeBlocking = view === "day" || view === "week";
  const showPanel = timeBlocking && (tablet ? panelOpen : sheetOpen);
  const defaultCalendar = typeof calendars.writable[0]?.id === "string" ? calendars.writable[0].id : "";
  const togglePanel = () => {
    if (!tablet) {
      setSheetOpen(!sheetOpen);
      return;
    }
    storePanelOpen(!panelOpen);
    setPanelOpen(!panelOpen);
  };
  // "Schedule…" (and a drop on the day list): the editor for the item on `day`, at the next quarter hour today.
  function openSchedule(source: Record<string, unknown>, day: string) {
    const start = suggestedStart(day, today, minutesNow(viewerTz));
    const form = blockForm(sourceTitle(source), day, start, defaultColor, defaultCalendar);
    const { title, all_day, start_time, end_date, end_time } = form;
    setSheetOpen(false);
    setEditing({
      event: null,
      date: day,
      prefill: { title, all_day, start_time, end_date, end_time },
      linkTo: String(source.id),
    });
  }
  // A drop on the week: the event at once, then its card.
  async function scheduleDrop(source: Record<string, unknown>, target: DropTarget) {
    if (!user || !defaultCalendar) return;
    const form = blockForm(sourceTitle(source), target.day, target.minutes, defaultColor, defaultCalendar);
    const id = await blockItem(user, String(source.id), form, me.time_zone);
    if (id) void navigate({ to: "/calendar", search: { date: target.day, view, event: id }, replace: true });
  }
  async function deleteEvent(row: Record<string, unknown>): Promise<boolean> {
    if (!user) return false;
    const id = String(row.id);
    const title = titleOf(row);
    const version = typeof row.version === "number" ? { base_version: row.version } : {};
    const result = await runWrite({
      name: "event_delete",
      run: () => mutate(user, { entity_type: "item", entity_id: id, op: "delete", ...version }),
      success: t("calendar.delete.done", { title }),
      undo: () => newStep("event.delete", { key: "undo.labels.eventDeleted", values: { title } }, { user, id }),
    });
    if (result.ok) {
      refocus.current = id;
      setDeleting(null);
    }
    return result.ok;
  }
  const occurrenceOf = (entry: DayEntry) => entry.key.slice(entry.key.lastIndexOf(":") + 1);
  const rowOf = (entry: DayEntry) => rows.find((candidate) => candidate.id === entry.id);
  // The selection belongs to the day list (its rows carry the checkboxes).
  const listed = view === "day" && !hours;
  const selection = useSelection(listed ? entries.map((entry) => entry.key) : [], {
    selectAllShortcut: listed,
  });
  const { clear: clearSelection } = selection;
  useEffect(() => {
    clearSelection();
  }, [date, view, clearSelection]);
  const selectedEntries = entries.filter((entry) => selection.isSelected(entry.key));
  const canChangeSelected = selectedEntries.every((entry) => calendars.canWrite(rowOf(entry)?.container_id));
  const [moving, setMoving] = useState(false);
  // +++===+++ 2026-11-07 — Hasan Alizada — HAAL-145 (UAT finding F6). Delete, colour and priority of the selection
  // (components/shared/itemBulk); a delete asks first.
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const selectedTargets = () =>
    selectedEntries.flatMap((entry) => {
      const row = rowOf(entry);
      return row ? [{ row, occurrence: occurrenceOf(entry) }] : [];
    });
  async function bulk(action: BarAction, value?: Color | Priority) {
    if (!user || moving) return;
    if (action === "move_next_day") {
      await moveSelected();
      return;
    }
    if (action === "delete") {
      if (!canChangeSelected) {
        notify.info(t("calendar.delete.viewOnly"));
        return;
      }
      setConfirmBulkDelete(true);
      return;
    }
    if (action !== "set_color" && action !== "set_priority") return;
    setMoving(true);
    await runItemBulk(user, action, selectedTargets(), value);
    setMoving(false);
  }
  async function moveSelected() {
    if (!user || moving) return;
    const targets = selectedEntries.flatMap((entry) => {
      const row = rowOf(entry);
      return row ? [{ row, occurrence: occurrenceOf(entry) }] : [];
    });
    setMoving(true);
    const ok = await moveToNextDay(user, targets);
    setMoving(false);
    if (ok) clearSelection();
  }
  async function moveOne(row: Record<string, unknown>, occurrence: string) {
    if (!user) return;
    setDetails(null);
    if (await moveToNextDay(user, [{ row, occurrence }])) refocus.current = String(row.id);
  }
  const detailsOf = (entry: DayEntry) => {
    const row = rows.find((candidate) => candidate.id === entry.id);
    if (!row || !user) return null;
    const calendar = calendars.byId.get(String(row.container_id));
    return (
      <EventDetails
        user={user}
        row={row}
        occurrence={occurrenceOf(entry)}
        calendarName={typeof calendar?.name === "string" ? calendar.name : null}
        writable={calendars.canWrite(row.container_id)}
        onEdit={() => {
          requestEdit(row, occurrenceOf(entry));
        }}
        onDelete={() => {
          requestDelete(row, occurrenceOf(entry));
        }}
        onMoveNextDay={() => {
          void moveOne(row, occurrenceOf(entry));
        }}
        onDuplicate={() => {
          setDetails(null);
          setDuplicating({ row, occurrence: occurrenceOf(entry) });
        }}
        onConvert={() => {
          setDetails(null);
          setConverting(row);
        }}
      />
    );
  };
  // The card of `focusEvent` opens once its entry is known (state adjusted while rendering, as for the editor's form).
  const [focused, setFocused] = useState<string | null>(null);
  if (focusEvent && focused !== focusEvent) {
    const entry = entries.find((candidate) => candidate.id === focusEvent);
    if (entry) {
      setFocused(focusEvent);
      setDetails(entry);
    }
  }
  // +++===+++ 2026-11-25 22:47 +04 — Hasan Alizada — HAAL-123 (D-126). The palette's new event: its editor, the title filled in.
  const [created, setCreated] = useState<string | null>(null);
  if ((createEvent ?? null) !== created) {
    setCreated(createEvent ?? null);
    if (createEvent !== undefined)
      setEditing({ event: null, ...(createEvent ? { prefill: { title: createEvent } } : {}) });
  }
  useEffect(() => {
    if (createEvent !== undefined) void navigate({ to: "/calendar", search: { date, view }, replace: true });
  }, [createEvent, navigate, date, view]);
  useEffect(() => {
    if (focusEvent && focused === focusEvent) {
      void navigate({ to: "/calendar", search: { date, view }, replace: true });
    }
  }, [focusEvent, focused, navigate, date, view]);
  useEffect(() => {
    const id = refocus.current;
    const asking = deleting !== null || choice !== null;
    if (asking || id === null || (id !== "" && entries.some((entry) => entry.id === id))) return;
    refocus.current = null;
    document.querySelector<HTMLElement>('[data-nav-id][tabindex="0"]')?.focus();
  }, [deleting, choice, entries]);
  const [shownDays, setShownDays] = useState<readonly string[]>([]);
  const marked = useMemo(
    () => new Set(shownDays.filter((day) => entriesOn(rows, day, viewerTz).length > 0)),
    [shownDays, rows, viewerTz],
  );

  // The day the keys move from is read when the key is pressed (a held key repeats faster than the page re-renders).
  const current = () => (router.state.location.search as { date?: string }).date ?? today;
  const go = useCallback(
    (target: string, nextView: CalendarViewKind = view) => {
      // +++===+++ 2026-11-29 — Hasan Alizada — HAAL-200 (D-132). Today itself is left out of the address: a reload or a
      // bookmark then opens the current day, not the day it was opened on.
      const date = target === todayIn(viewerTz) ? undefined : target;
      void navigate({ to: "/calendar", search: { date, view: nextView }, replace: true });
    },
    [navigate, view, viewerTz],
  );
  const switchView = (next: CalendarViewKind, day: string = current()) => {
    storeView(next);
    go(day, next);
  };
  useShortcut({
    id: "calendar:previous-day",
    keys: ["Left"],
    group: "navigation",
    label: navLabel("previous"),
    handler: () => {
      go(shift(current(), -1));
    },
  });
  useShortcut({
    id: "calendar:next-day",
    keys: ["Right"],
    group: "navigation",
    label: navLabel("next"),
    handler: () => {
      go(shift(current(), 1));
    },
  });
  // +++===+++ 2026-12-30 — Hasan Alizada — HAAL-281 (D-168). A day or a week with nothing of what the calendar shows — no event,
  // no due date — offers the nearest days that have something; searched only then.
  const nearestDays = useMemo(() => {
    if (!loaded || (view !== "day" && view !== "week")) return null;
    const list = view === "week" ? days : oneDay;
    const [first = date, last = first] = [list[0], list[list.length - 1]];
    const dues = duesOn(list);
    const events = entriesOnDays(rows, list, viewerTz);
    if (list.some((day) => (events.get(day)?.length ?? 0) + (dues.get(day)?.length ?? 0) > 0)) return null;
    const dates = new Set(allRows.flatMap((row) => (typeof row.due_date === "string" ? [row.due_date] : [])));
    const dueDays = [...duesOn([...dates])].flatMap(([day, found]) => (found.length > 0 ? [day] : []));
    return nearestBusyDays(rows, dueDays, first, last, viewerTz);
  }, [loaded, view, days, oneDay, date, duesOn, rows, allRows, viewerTz]);
  const nearest = nearestDays ? (
    <NearestDays
      {...nearestDays}
      date={date}
      onDay={(day) => {
        go(day);
        // The pressed button leaves with the empty day: the focus stays in the calendar.
        area?.focus();
      }}
    />
  ) : null;
  const swipeArea = useSwipe((direction) => {
    go(shift(current(), direction));
  });
  useShortcut({
    id: "calendar:today",
    keys: ["T"],
    group: "navigation",
    label: "calendar.nav.goToday",
    handler: () => {
      go(todayIn(viewerTz));
    },
  });
  useShortcut({
    id: "calendar:view-day",
    keys: ["D"],
    group: "navigation",
    label: "calendar.views.dayKey",
    handler: () => {
      switchView("day");
    },
  });
  useShortcut({
    id: "calendar:view-week",
    keys: ["W"],
    group: "navigation",
    label: "calendar.views.weekKey",
    handler: () => {
      switchView("week");
    },
  });
  useShortcut({
    id: "calendar:view-month",
    keys: ["M"],
    group: "navigation",
    label: "calendar.views.monthKey",
    handler: () => {
      switchView("month");
    },
  });
  useShortcut({
    id: "calendar:view-agenda",
    keys: ["A"],
    group: "navigation",
    label: "calendar.views.agendaKey",
    handler: () => {
      switchView("agenda");
    },
  });
  useShortcut({
    id: "calendar:new-event",
    keys: ["N"],
    group: "items",
    label: "calendar.editor.newButton",
    enabled: editing === null && details === null && deleting === null && choice === null && duplicating === null,
    handler: () => {
      setEditing({ event: null });
    },
  });

  // +++===+++ 2026-12-03 — Hasan Alizada — HAAL-221. G: "Go to date" under the small month, wherever it is — the
  // sidebar opened on a desktop, the overlay on a tablet, the date sheet on a phone (D-141).
  useShortcut({
    id: "calendar:go-to-date",
    keys: ["G"],
    group: "navigation",
    label: "calendar.nav.goToDateKey",
    handler: () => {
      if (desktop) {
        storeSidebarOpen(true);
        setPinned(true);
      } else if (tablet) {
        setOverlayOpen(true);
      } else {
        setPickerOpen(true);
      }
      // The field appears with the sidebar or the sheet: a few frames at most.
      let tries = 0;
      const focus = () => {
        const field = document.querySelector<HTMLInputElement>("[data-go-to-date]");
        if (field) field.focus();
        else if (tries++ < 20) requestAnimationFrame(focus);
      };
      requestAnimationFrame(focus);
    },
  });

  function toggleSidebar() {
    if (desktop) {
      storeSidebarOpen(!pinned);
      setPinned(!pinned);
    } else {
      setOverlayOpen(!overlayOpen);
    }
  }

  const miniMonth = (onPicked?: () => void) => (
    <>
      <MiniMonth
        selected={date}
        today={today}
        weekStart={weekStart}
        marked={marked}
        onMonthShown={setShownDays}
        onSelect={(picked) => {
          go(picked);
          onPicked?.();
        }}
      />
      <OverdueCounter rows={rows} viewerTz={viewerTz} />
      {/* +++===+++ 2026-10-29 — Hasan Alizada — HAAL-094. The user's calendars (D-82). */}
      {user ? <CalendarList user={user} calendars={calendars} items={allRows} /> : null}
    </>
  );
  const sidebarOpen = desktop ? pinned : overlayOpen;

  const dayList = (
    <DayList
      user={user}
      date={date}
      entries={entries}
      dues={dayDues}
      open={openAt}
      boundary={area}
      inPopover={tablet}
      onOpen={setDetails}
      onClose={closeDetails}
      details={detailsOf}
      onDelete={(entry) => {
        const row = rows.find((candidate) => candidate.id === entry.id);
        if (row) requestDelete(row, occurrenceOf(entry));
      }}
      selection={selection}
      canChangeSelected={canChangeSelected}
      busy={moving}
      onBulk={(action, value) => {
        void bulk(action, value);
      }}
      nearest={nearest}
    />
  );
  const panel = (draggable: boolean) =>
    user ? (
      <TimeBlockPanel
        user={user}
        draggable={draggable}
        hint={t(
          !draggable
            ? "calendar.timeBlock.phoneHint"
            : view === "week"
              ? "calendar.timeBlock.hint"
              : hours
                ? "calendar.timeBlock.hoursHint"
                : "calendar.timeBlock.dayHint",
        )}
        showTitle={tablet}
        onSchedule={(source) => {
          openSchedule(source, date);
        }}
      />
    ) : null;

  // The hour grid is on screen: the week, or the day on the hours.
  const grid = view === "week" || hours;
  const scaleSelect = grid ? (
    <TimeScaleSelect
      scale={timeScale}
      onChange={(scale) => {
        if (user) void setSettingChoice(client, user, "time_scale", scale, timeScale);
      }}
    />
  ) : null;

  const layoutSwitch = (
    <DayLayoutSwitch
      layout={dayLayout}
      onChange={(layout) => {
        if (user) void setSettingChoice(client, user, "day_layout", layout, dayLayout);
      }}
    />
  );

  return (
    <div className="flex h-full min-h-0">
      {desktop && pinned ? (
        <aside
          id="calendar-sidebar"
          aria-label={t("calendar.nav.sidebar")}
          className="relative w-[248px] shrink-0 overflow-y-auto border-r border-line bg-surface p-3"
        >
          {miniMonth()}
        </aside>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* +++===+++ 2026-11-25 18:27 +04 — Hasan Alizada — HAAL-196. From a tablet up the header keeps one line: it
            measures what fits and folds in turn the label of Notes & cards, the label of New event, the width of the
            search and its label (useFitLevel) — fixed widths could not, as the date, the view and the sidebar change
            what it needs. When even that does not fit it breaks after the date, never leaving a button alone below.
            A phone wraps it by design. */}
        <div
          ref={headerRef}
          className="group/header flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-2 py-1.5 md:px-4"
        >
          {tablet ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t(sidebarOpen ? "calendar.nav.hideSidebar" : "calendar.nav.showSidebar")}
              aria-expanded={sidebarOpen}
              {...(desktop ? { "aria-controls": "calendar-sidebar" } : {})}
              onClick={toggleSidebar}
            >
              <PanelLeft aria-hidden />
            </Button>
          ) : null}
          {/* +++===+++ 2026-11-18 22:47 +04 — Hasan Alizada — HAAL-187. ‹ Today › come before the date, whose length
              changes from day to day, so they stay in place in every view; on a phone a long date is cut, not wrapped. */}
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label={t(navLabel("previous"))}
              onClick={() => {
                go(shift(date, -1));
              }}
            >
              <ChevronLeft aria-hidden />
            </Button>
            {/* +++===+++ 2026-11-29 — Hasan Alizada — HAAL-200 (D-132). Always active, as in the legacy app (F-03): it takes
                the date at the click, so after midnight it brings the new day (it was disabled on "today" as read at the
                last render). */}
            <Button
              onClick={() => {
                go(todayIn(viewerTz));
              }}
            >
              {t("calendar.nav.today")}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t(navLabel("next"))}
              onClick={() => {
                go(shift(date, 1));
              }}
            >
              <ChevronRight aria-hidden />
            </Button>
          </div>
          {tablet ? (
            <div className="flex min-w-0 items-baseline gap-2">
              <h1 className="text-lg font-semibold">
                <span className="sr-only">{t("pages.calendar.title")}: </span>
                {title}
              </h1>
              {weekday ? <span className="text-[13px] text-muted">{weekday}</span> : null}
            </div>
          ) : (
            <h1 className="min-w-0 flex-1 text-base font-semibold">
              <span className="sr-only">{t("pages.calendar.title")}: </span>
              <Button
                variant="ghost"
                className="max-w-full px-2 text-base font-semibold"
                // +++===+++ 2026-11-26 14:00 +04 — Hasan Alizada — HAAL-143 (WCAG 2.5.3, D-127). The name begins with
                // the words shown ("Jun 13 – 19, 2027"), then the chosen day when they do not already name it.
                aria-label={t("calendar.nav.chooseDate", {
                  date: label.includes(title) ? label : `${title}, ${label}`,
                })}
                onClick={() => {
                  setPickerOpen(true);
                }}
              >
                <span className="truncate">{title}</span>
                <ChevronDown aria-hidden />
              </Button>
            </h1>
          )}
          {/* A phone ends the first line after the date: the rest goes to the next lines. So does a larger header that
              does not fit even folded (HAAL-196); the rest then keeps to the right of the second line. */}
          <div aria-hidden data-fold-break className="hidden h-0 basis-full md:group-data-[fold-wrap]/header:block" />
          <div aria-hidden className="h-0 basis-full max-md:order-1 md:hidden" />
          <div className="flex w-full items-center max-md:order-last md:ml-auto md:w-auto">
            {/* +++===+++ 2026-11-22 09:40 +04 — Hasan Alizada — HAAL-191 (D-117). The clock, the week and the day
                stand out: one framed group in the text colour, medium weight, the values parted by thin lines (they
                were small grey text, hard to see). */}
            <div
              data-header-info
              className="flex items-center divide-x divide-line rounded-md border border-line bg-surface text-[13px] font-medium text-fg md:text-sm [&>*]:px-2.5 [&>*]:py-1"
            >
              <LiveClock timeZone={viewerTz} />
              <span className="flex items-center gap-1.5">
                <IsoWeekLabel date={date} />
                <WeekAbBadge date={date} />
              </span>
              {view === "day" ? <DayNumberLabel date={date} /> : null}
            </div>
            {/* A phone has no room for it beside the views: it ends the line of the clock. */}
            {!tablet && (view === "day" || grid) ? (
              <div className="ml-auto flex items-center gap-2">
                {scaleSelect}
                {view === "day" ? layoutSwitch : null}
              </div>
            ) : null}
          </div>
          {timeBlocking ? (
            <Button
              variant={showPanel ? "primary" : "secondary"}
              aria-pressed={showPanel}
              aria-label={t("calendar.timeBlock.toggle")}
              onClick={togglePanel}
              // On a phone it joins the views on the second line, leaving the first to ‹ Today › and the date.
              className="max-md:order-1"
            >
              <StickyNote aria-hidden />
              {/* A header short of room keeps it on the line as an icon, like New event. */}
              <span className="group-data-[fold-1]/header:sr-only">{t("calendar.timeBlock.toggle")}</span>
            </Button>
          ) : null}
          {/* +++===+++ 2026-11-23 15:00 +04 — Hasan Alizada — HAAL-039 (D-119). The search field; on phones it is in the
              top bar. */}
          <SearchField
            className="w-40 max-md:hidden group-data-[fold-3]/header:w-28 group-data-[fold-4]/header:w-auto"
            labelClassName="group-data-[fold-4]/header:sr-only"
            keyClassName="group-data-[fold-4]/header:hidden"
          />
          <div className="flex items-center gap-2 max-md:order-1 max-md:ml-auto">
            {tablet ? scaleSelect : null}
            {view === "day" && tablet ? layoutSwitch : null}
            <ViewSwitch view={view} onChange={switchView} />
          </div>
          {tablet ? (
            <Button
              variant="primary"
              onClick={() => {
                setEditing({ event: null });
              }}
            >
              <Plus aria-hidden />
              {/* A header short of room (sidebar open, long range title) keeps the button on the line as an icon. */}
              <span className="group-data-[fold-2]/header:sr-only">{t("calendar.editor.newButton")}</span>
            </Button>
          ) : null}
        </div>
        {/* The content follows a swipe sideways; the outer box keeps it from widening the page. */}
        <div ref={setArea} tabIndex={-1} className="flex min-h-0 flex-1 flex-col overflow-hidden outline-none">
          <div ref={swipeArea} className="flex min-h-0 flex-1 flex-col touch-pan-y touch-pinch-zoom">
            {agenda ? (
              <div className="relative min-h-0 flex-1 overflow-y-auto">
                <AgendaList
                  key={`${date}:${String(agendaLength)}`}
                  user={user}
                  days={agendaRange}
                  rows={rows}
                  duesOn={duesOn}
                  viewerTz={viewerTz}
                  today={today}
                  anchor={{
                    open: openAt,
                    boundary: area,
                    onOpen: setDetails,
                    onClose: closeDetails,
                    inPopover: tablet,
                    details: detailsOf,
                  }}
                  onDay={(day) => {
                    switchView("day", day);
                  }}
                />
              </div>
            ) : month ? (
              <div className="min-h-0 flex-1">
                <MonthGrid
                  weeks={weeks}
                  month={monthOf(date)}
                  date={date}
                  today={today}
                  rows={rows}
                  duesOn={duesOn}
                  viewerTz={viewerTz}
                  anchor={{
                    open: openAt,
                    boundary: area,
                    onOpen: setDetails,
                    onClose: closeDetails,
                    inPopover: tablet,
                    details: detailsOf,
                  }}
                  compact={!tablet}
                  onDay={(day) => {
                    switchView("day", day);
                  }}
                  canDrag={canDrag}
                  onDrop={dropEvent}
                />
              </div>
            ) : week || hours ? (
              <div className="min-h-0 flex-1">
                <WeekGrid
                  days={week ? days : oneDay}
                  rows={rows}
                  duesOn={duesOn}
                  viewerTz={viewerTz}
                  today={today}
                  open={openAt}
                  boundary={area}
                  inPopover={tablet}
                  onOpen={setDetails}
                  onClose={closeDetails}
                  details={detailsOf}
                  canDrag={canDrag}
                  onDrop={dropEvent}
                  loaded={loaded}
                  nearest={nearest}
                  {...(tablet && showPanel
                    ? {
                        aside: (
                          <aside className="flex w-72 shrink-0 flex-col border-l border-line p-3">{panel(true)}</aside>
                        ),
                        onSchedule: (source: Record<string, unknown>, target: DropTarget) =>
                          void scheduleDrop(source, target),
                      }
                    : {})}
                />
              </div>
            ) : tablet && showPanel ? (
              // The day list has no hours: a note or card dropped on it opens the editor for that day.
              <CalendarDnd
                onDrop={() => undefined}
                onSchedule={(source) => {
                  openSchedule(source, date);
                }}
              >
                <div className="flex min-h-0 flex-1">
                  <DropArea
                    id={`day:${date}`}
                    data={{ kind: "day", day: date }}
                    className="relative min-h-0 min-w-0 flex-1 overflow-y-auto"
                  >
                    {dayList}
                  </DropArea>
                  <aside className="flex w-72 shrink-0 flex-col border-l border-line p-3">{panel(true)}</aside>
                </div>
              </CalendarDnd>
            ) : (
              <div className="relative min-h-0 flex-1 overflow-y-auto">{dayList}</div>
            )}
          </div>
        </div>
      </div>
      {tablet && !desktop ? (
        <Sheet open={overlayOpen} onOpenChange={setOverlayOpen}>
          <SheetContent title={t("calendar.nav.sidebar")} closeLabel={t("common.close")}>
            {miniMonth(() => {
              setOverlayOpen(false);
            })}
          </SheetContent>
        </Sheet>
      ) : null}
      {/* +++===+++ 2026-10-30 — Hasan Alizada — HAAL-124. On phones the panel is a sheet: Schedule… only. */}
      {!tablet ? (
        <Sheet
          open={showPanel}
          onOpenChange={(open) => {
            if (!open) setSheetOpen(false);
          }}
        >
          <SheetContent title={t("calendar.timeBlock.title")} closeLabel={t("common.close")}>
            <div className="flex max-h-[70dvh] min-h-0 flex-col">{panel(false)}</div>
          </SheetContent>
        </Sheet>
      ) : null}
      {/* The selection bar sits at the bottom on phones; the new-event button would cover it. */}
      {!tablet && selection.count === 0 ? (
        <Button
          variant="primary"
          size="icon"
          aria-label={t("calendar.editor.newButton")}
          className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 size-14 rounded-full shadow-lg"
          onClick={() => {
            setEditing({ event: null });
          }}
        >
          <Plus className="size-6" aria-hidden />
        </Button>
      ) : null}
      {!tablet ? (
        <Dialog
          open={details !== null}
          onOpenChange={(open) => {
            if (!open) setDetails(null);
          }}
        >
          {details ? (
            <DialogContent title={t("calendar.details.title")} closeLabel={t("common.close")}>
              {detailsOf(details)}
            </DialogContent>
          ) : null}
        </Dialog>
      ) : null}
      {duplicating && user ? (
        <DuplicateDialog
          user={user}
          row={duplicating.row}
          occurrence={duplicating.occurrence}
          onClose={() => {
            setDuplicating(null);
          }}
          onDone={(id, target) => {
            setDuplicating(null);
            void navigate({ to: "/calendar", search: { date: target, view, event: id }, replace: true });
          }}
        />
      ) : null}
      {converting && user ? (
        <ConvertDialog
          user={user}
          row={converting}
          onClose={() => {
            setConverting(null);
          }}
          onDone={(target) => {
            setConverting(null);
            void navigate(target);
          }}
        />
      ) : null}
      <ConfirmDialog
        open={confirmBulkDelete}
        title={t("bulk.confirm.title", { count: selection.count })}
        body={t("bulk.confirm.body")}
        confirmLabel={t("bulk.confirm.delete")}
        danger
        focusConfirm
        onConfirm={async () => {
          if (!user) return;
          setMoving(true);
          const ok = await runItemBulk(user, "delete", selectedTargets());
          setMoving(false);
          setConfirmBulkDelete(false);
          if (ok) clearSelection();
        }}
        onClose={() => {
          setConfirmBulkDelete(false);
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        title={t("calendar.delete.title")}
        body={deleting ? t("calendar.delete.body", { title: titleOf(deleting) }) : ""}
        confirmLabel={t("calendar.delete.confirm")}
        danger
        focusConfirm
        onCloseAutoFocus={(event) => {
          event.preventDefault();
        }}
        onConfirm={async () => {
          if (deleting) await deleteEvent(deleting);
        }}
        onClose={() => {
          refocus.current = "";
          setDeleting(null);
        }}
      />
      <OccurrenceChoice
        open={choice !== null}
        title={t(
          choice?.kind === "edit"
            ? "calendar.occurrence.editTitle"
            : choice?.kind === "move"
              ? "calendar.occurrence.moveTitle"
              : "calendar.occurrence.deleteTitle",
        )}
        body={
          choice
            ? t(
                choice.kind === "edit"
                  ? "calendar.occurrence.editBody"
                  : choice.kind === "move"
                    ? onlyThis
                      ? "calendar.occurrence.moveOnlyThisBody"
                      : "calendar.occurrence.moveBody"
                    : "calendar.occurrence.deleteBody",
                { title: titleOf(choice.row), date: dayLabel(choice.date, i18n.language) },
              )
            : ""
        }
        thisLabel={t(choice?.kind === "delete" ? "calendar.occurrence.deleteThis" : "calendar.occurrence.editThis")}
        followingLabel={
          onlyThis
            ? undefined
            : t(choice?.kind === "delete" ? "calendar.occurrence.deleteFollowing" : "calendar.occurrence.editFollowing")
        }
        allLabel={
          onlyThis
            ? undefined
            : t(choice?.kind === "delete" ? "calendar.occurrence.deleteAll" : "calendar.occurrence.editAll")
        }
        danger={choice?.kind === "delete"}
        onChoose={answer}
        onClose={() => {
          refocus.current = "";
          setChoice(null);
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
        }}
      />
      {editing ? (
        <EventEditor
          date={editing.date ?? date}
          event={editing.event}
          {...(editing.occurrence ? { occurrence: editing.occurrence } : {})}
          {...(editing.following ? { following: true } : {})}
          {...(editing.prefill ? { prefill: editing.prefill } : {})}
          {...(editing.linkTo ? { linkTo: editing.linkTo } : {})}
          onShowEvent={(id, day) => {
            go(day);
            setDetails(entriesOn(rows, day, viewerTz).find((entry) => entry.id === id) ?? null);
          }}
          onClose={() => {
            setEditing(null);
          }}
        />
      ) : null}
      {!tablet ? (
        <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
          <DialogContent title={t("calendar.nav.pickDate")} closeLabel={t("common.close")}>
            {miniMonth(() => {
              setPickerOpen(false);
            })}
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
