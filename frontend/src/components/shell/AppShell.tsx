// +++===+++ 2026-10-14 — Hasan Alizada — HAAL-017. Application shell (wireframes D1/M2): icon rail on ≥ md screens,
// top bar + slide-out drawer on phones. Active route is exposed with aria-current for assistive technology.
// +++===+++ 2026-10-15 — Hasan Alizada — HAAL-164. Admin-only items are shown to administrators only.
// +++===+++ 2026-10-15 — Hasan Alizada — HAAL-166. The signed-in user's avatar links to the profile (Settings).
// +++===+++ 2026-10-15 — Hasan Alizada — HAAL-169. Notice when the device and profile time zones differ.
// +++===+++ 2026-10-16 — Hasan Alizada — HAAL-034. A write that finds the session expired offers "Sign in", which
// returns to the current page afterwards (drafts bring the text back).
// +++===+++ 2026-10-16 — Hasan Alizada — HAAL-035. Undo / redo shortcuts for the signed-in user.
// +++===+++ 2026-10-16 — Hasan Alizada — HAAL-037. Shortcut overlay button in the rail ("?" anywhere); navigation,
// header and content are regions for F6 / Shift+F6.
// +++===+++ 2026-10-19 — Hasan Alizada — HAAL-044. The avatar opens the user menu (rail dropdown, drawer list). A
// drawer entry that focuses its target keeps the focus there when the drawer closes.
// +++===+++ 2026-10-19 — Hasan Alizada — HAAL-045. The user's settings are applied on this device (theme sync).
// +++===+++ 2026-10-19 — Hasan Alizada — HAAL-048. Notification bell in the rail; "Notifications" in the drawer.
// +++===+++ 2026-10-21 — Hasan Alizada — HAAL-170. Rail targets are 44 px on touch tablets, 40 px with a mouse.
// +++===+++ 2026-10-21 — Hasan Alizada — HAAL-051. Offline banner above the content.
// +++===+++ 2026-11-09 — Hasan Alizada — HAAL-154. The demo's banner above it.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { Menu } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { meQuery, meQueryKey } from "@/api/session";
import { installUnloadGuard, setSessionExpiredHandler } from "@/api/write";
import { Button } from "@/components/ui/button";
import {
  NotificationBell,
  NotificationsDialog,
  NotificationsEntry,
} from "@/components/notifications/NotificationCenter";
import { useReminderToasts } from "@/components/notifications/useReminderToasts";
import { useSettingsSync } from "@/components/settings/useSettingsSync";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { SearchField } from "@/components/search/SearchField";
import { SearchDialog } from "@/components/search/SearchLauncher";
import { allowDrafts } from "@/lib/drafts";
import { listenToWorker } from "@/lib/push";
import { setBeforePush, startSync } from "@/sync";

import { ConnectionStatus } from "./ConnectionStatus";
import { UpdateBanner } from "@/components/updates/UpdateBanner";
import { DemoBanner } from "./DemoBanner";
import { OfflineBanner } from "./OfflineBanner";
import { ShortcutsOverlay } from "./ShortcutsOverlay";
import { TimeZoneMismatch } from "./TimeZoneMismatch";
import { UndoHistoryDialog } from "./UndoHistoryDialog";
import { UserMenuButton, UserMenuList } from "./UserMenu";
import { MODULE_ITEMS, SECONDARY_ITEMS, type NavItem } from "./nav-items";
import { useAppBadge } from "./useAppBadge";
import { useModuleShortcuts } from "./useModuleShortcuts";
import { useUndoShortcuts } from "./useUndoShortcuts";
import { useUserMenu } from "./useUserMenu";
import { useSigningOut } from "@/lib/useSignOut";
import { sendKeptSettings } from "@/api/settingChoice";
import { log } from "@/lib/log";
import "./appModules";

const LOGO_SRC = "/icon.svg";

function RailLink({ item }: { item: NavItem }) {
  const { t } = useTranslation();
  const label = t(item.labelKey);
  const title = item.shortcutDigit ? `${label} · ${t("nav.shortcut", { keys: `Alt+${item.shortcutDigit}` })}` : label;
  return (
    <Link
      to={item.to}
      aria-label={label}
      title={title}
      className="flex size-11 items-center justify-center rounded-sm text-muted hover:bg-surface-2 hover:text-fg pointer-fine:size-10"
      activeProps={{ className: "bg-primary-tint !text-primary", "aria-current": "page" }}
    >
      <item.icon className="size-5" aria-hidden />
    </Link>
  );
}

function DrawerLink({ item, onNavigate }: { item: NavItem; onNavigate: () => void }) {
  const { t } = useTranslation();
  return (
    <Link
      to={item.to}
      onClick={onNavigate}
      className="flex h-11 items-center gap-3 rounded-sm px-3 font-medium text-fg hover:bg-surface"
      activeProps={{ className: "bg-primary-tint !text-primary", "aria-current": "page" }}
    >
      <item.icon className="size-5" aria-hidden />
      {t(item.labelKey)}
    </Link>
  );
}

export function AppShell() {
  const { t } = useTranslation();
  // +++===+++ 2026-12-04 08:00 +04 — Hasan Alizada — HAAL-226. Moved here from App: writes happen inside the app only.
  useEffect(() => installUnloadGuard(), []);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerFocusMoved = useRef(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const { data: me } = useQuery(meQuery);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const here = useRouterState({ select: (state) => state.location.href });
  const goToSignIn = useCallback(() => {
    // The cached profile still says "signed in"; forget it so the sign-in page does not bounce back.
    queryClient.setQueryData(meQueryKey, null);
    void navigate({ to: "/login", search: { redirect: here } });
  }, [navigate, here, queryClient]);
  useEffect(() => {
    setSessionExpiredHandler(goToSignIn);
    return () => {
      setSessionExpiredHandler(null);
    };
  }, [goToSignIn]);
  // +++===+++ 2026-12-04 21:00 +04 — Hasan Alizada — HAAL-230. The app opens from the profile on this device and checks
  // the session in the background (sessionAtStart): when the server says the session has ended, the sign-in page
  // follows. Not while signing out: that goes to the sign-in page by itself.
  const signingOut = useSigningOut();
  const shownWithUser = useRef(false);
  useEffect(() => {
    if (me) shownWithUser.current = true;
    else if (me === null && shownWithUser.current && !signingOut) {
      shownWithUser.current = false;
      log.info("session_ended_on_server");
      goToSignIn();
    }
  }, [me, signingOut, goToSignIn]);
  const secondaryItems = SECONDARY_ITEMS.filter((item) => !item.adminOnly || me?.role === "admin");
  const userMenu = useUserMenu();
  useModuleShortcuts();
  useSettingsSync();
  useAppBadge(me?.id);
  // +++===+++ 2026-10-21 — Hasan Alizada — HAAL-052. The sync engine of the signed-in user (also with the profile
  // cached on this device: offline it waits for the connection).
  const userId = me?.id;
  // +++===+++ 2026-12-04 21:30 +04 — Hasan Alizada — HAAL-230. The view switches kept on this device go with each sync
  // turn, before the outbox (set before the engine starts: the effects run in this order).
  useEffect(() => {
    setBeforePush((user) => sendKeptSettings(queryClient, user));
    return () => {
      setBeforePush(null);
    };
  }, [queryClient]);
  useEffect(() => {
    if (!userId) return;
    // +++===+++ 2026-11-09 — Hasan Alizada — HAAL-154. A new session in this tab may keep drafts again (signing out stopped them).
    allowDrafts(userId);
    startSync(userId, queryClient);
  }, [userId, queryClient]);
  useUndoShortcuts(me?.id ?? null);
  // +++===+++ 2026-10-28 — Hasan Alizada — HAAL-091. Reminders that fire while the app is open.
  useReminderToasts(me?.id ?? null);
  // +++===+++ 2026-10-28 — Hasan Alizada — HAAL-091 (stage 2). A system notification clicked while the app is open:
  // the service worker asks this window to show the reminder's day.
  useEffect(
    () =>
      listenToWorker((url) => {
        void navigate({ href: url });
      }),
    [navigate],
  );
  const closeDrawer = () => {
    setDrawerOpen(false);
  };

  // +++===+++ 2026-12-06 12:30 +04 — Hasan Alizada — HAAL-241. The installed app on a phone with rounded corners (an
  // iPhone 17 in the owner's screenshot) fills the screen: the page keeps out of the safe area at the sides and at the
  // bottom, so the rounded corners and the home indicator no longer cut its last rows (the top bar did so already).
  return (
    <div className="flex h-full flex-col pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] md:flex-row">
      <a
        href="#main"
        className="sr-only z-50 rounded-sm bg-primary px-3 py-2 text-primary-ink focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t("app.skipToContent")}
      </a>

      {/* Desktop / tablet: icon rail */}
      <nav
        aria-label={t("nav.label")}
        data-region="navigation"
        tabIndex={-1}
        className="hidden w-14 shrink-0 flex-col items-center gap-1.5 border-r border-line bg-surface py-3 md:flex"
      >
        <img src={LOGO_SRC} alt={t("app.name")} width={32} height={32} className="mb-2 size-8" />
        {MODULE_ITEMS.map((item) => (
          <RailLink key={item.to} item={item} />
        ))}
        <div className="flex-1" />
        {secondaryItems.map((item) => (
          <RailLink key={item.to} item={item} />
        ))}
        {me ? <NotificationBell /> : null}
        <ShortcutsOverlay className="pointer-fine:size-10" />
        <UserMenuButton actions={userMenu.actions} />
        <div className="mt-2">
          <ConnectionStatus compact />
        </div>
      </nav>

      {/* Phone: top bar with drawer */}
      <header
        data-region="header"
        tabIndex={-1}
        className="flex items-center gap-2 border-b border-line px-2 pt-[env(safe-area-inset-top)] outline-none md:hidden"
      >
        <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
          <SheetTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("nav.openMenu")}
              className="size-11"
              data-user-menu-button
            >
              <Menu className="size-5" aria-hidden />
            </Button>
          </SheetTrigger>
          <SheetContent
            title={t("app.name")}
            closeLabel={t("nav.closeMenu")}
            onCloseAutoFocus={(event) => {
              if (drawerFocusMoved.current) event.preventDefault();
              drawerFocusMoved.current = false;
            }}
          >
            <nav aria-label={t("nav.label")} className="flex flex-col gap-1">
              {MODULE_ITEMS.map((item) => (
                <DrawerLink key={item.to} item={item} onNavigate={closeDrawer} />
              ))}
              <div className="my-2 border-t border-line" />
              {secondaryItems.map((item) => (
                <DrawerLink key={item.to} item={item} onNavigate={closeDrawer} />
              ))}
              {me ? (
                <NotificationsEntry
                  onOpen={() => {
                    drawerFocusMoved.current = true; // the dialog takes the focus
                    closeDrawer();
                    setNotificationsOpen(true);
                  }}
                />
              ) : null}
            </nav>
            <div className="mt-auto flex flex-col gap-3">
              <UserMenuList
                actions={userMenu.actions}
                onSelect={(action) => {
                  drawerFocusMoved.current = action.movesFocus ?? false;
                  closeDrawer();
                }}
              />
              <ConnectionStatus />
            </div>
          </SheetContent>
        </Sheet>
        <img src={LOGO_SRC} alt="" width={24} height={24} className="size-6" />
        <span className="font-semibold">{t("app.name")}</span>
        {/* +++===+++ 2026-11-23 15:05 +04 — Hasan Alizada — HAAL-039 (D-119). Search on phones, in the top bar. */}
        {/* +++===+++ 2026-11-25 22:47 +04 — Hasan Alizada — HAAL-123 (D-126). A phone has no Ctrl+K: its field opens
            the window as the command palette, the commands listed while nothing is typed. */}
        <SearchField className="mr-1 ml-auto w-36" palette />
      </header>

      {/* +++===+++ 2026-11-19 09:25 +04 — Hasan Alizada — HAAL-188. One scroll bar: the banners and the page form a
          column, so a page of full height takes what the banners leave; main and every scrolling box are positioned,
          so the hidden labels (sr-only, absolute) stay inside them instead of making the window scroll empty space. */}
      <main
        id="main"
        data-region="content"
        tabIndex={-1}
        className="relative flex min-w-0 flex-1 flex-col overflow-auto pb-[env(safe-area-inset-bottom)] outline-none"
      >
        <DemoBanner onReset={goToSignIn} />
        <OfflineBanner />
        <TimeZoneMismatch />
        {/* +++===+++ 2026-12-04 12:00 +04 — Hasan Alizada — HAAL-227. A new release, for administrators (D-144). */}
        <UpdateBanner isAdmin={me?.role === "admin"} />
        <div className="min-h-0 flex-1">
          <Outlet />
        </div>
      </main>
      {userMenu.dialogs}
      <NotificationsDialog open={notificationsOpen} onOpenChange={setNotificationsOpen} />
      <SearchDialog />
      {/* +++===+++ 2026-12-06 17:00 +04 — Hasan Alizada — HAAL-243 (D-155). The History panel of undo. */}
      <UndoHistoryDialog />
    </div>
  );
}
