// +++===+++ 2026-10-19 — Hasan Alizada — HAAL-044. One sign-out flow for the user menu and the profile section (D-39):
// with unsaved drafts on this device it asks first (they are deleted with the session), then signs out and opens the
// sign-in page. Returns the action and the confirmation dialog to render. returnFocus: where the focus goes when the
// confirmation is cancelled (the user menu's button; by default the element that had it).
// +++===+++ 2026-10-21 — Hasan Alizada — HAAL-052. First the changes waiting in the outbox are sent (up to 5 s); what is
// still unsent (no connection) is named in the confirmation: "N changes will be lost".
// +++===+++ 2026-12-04 18:30 +04 — Hasan Alizada — HAAL-228. One sign-out at a time, for the whole tab: a second press
// while the first is sending the outbox (up to 5 s) is ignored. It used to run a second sign-out after the first had
// ended the session and deleted the local database; its sync got 401 and opened the database again (empty, one meta
// row), and its logout got 401 too. The buttons say "Signing out…" meanwhile.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { meQuery, signOut } from "@/api/session";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { countDrafts } from "@/lib/drafts";
import { dirtyEditorCount } from "@/lib/unsaved";
import { log } from "@/lib/log";
import { prepareSignOut } from "@/sync";

let signingOut = false;
const listeners = new Set<() => void>();

function setSigningOut(value: boolean): void {
  signingOut = value;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True from the press of "Sign out" until the sign-in page (or until the confirmation is cancelled). */
export function useSigningOut(): boolean {
  return useSyncExternalStore(subscribe, () => signingOut);
}

export function useSignOut(returnFocus?: () => void): { requestSignOut: () => void; signOutDialog: ReactNode } {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data: me } = useQuery(meQuery);
  const [confirming, setConfirming] = useState<{ drafts: number; unsent: number } | null>(null);

  async function finish() {
    try {
      await signOut(queryClient);
      // +++===+++ 2026-11-09 — Hasan Alizada — HAAL-154. The person has answered and the session is over: the guard of an
      // open form must not hold the way out (it would say the changes stay on this device, and they have just been deleted).
      await navigate({ to: "/login", replace: true, ignoreBlocker: true });
    } finally {
      setSigningOut(false);
    }
  }

  function requestSignOut() {
    if (!me) return;
    if (signingOut) {
      log.info("sign_out_already_running");
      return;
    }
    setSigningOut(true);
    Promise.all([countDrafts(me.id), prepareSignOut(me.id)])
      .then(([drafts, unsent]) => {
        // +++===+++ 2026-11-09 — Hasan Alizada — HAAL-154. Text typed in the last second has no draft yet, and is lost too.
        const unsaved = drafts + dirtyEditorCount();
        if (unsaved > 0 || unsent > 0) setConfirming({ drafts: unsaved, unsent });
        else void finish();
      })
      .catch(() => {
        setSigningOut(false);
      });
  }

  const signOutDialog = (
    <ConfirmDialog
      open={confirming !== null}
      title={t(confirming?.unsent ? "sync.signOutTitle" : "drafts.signOutTitle")}
      body={[
        ...(confirming?.unsent ? [t("sync.signOutBody", { count: confirming.unsent })] : []),
        ...(confirming?.drafts ? [t("drafts.signOutBody")] : []),
      ].join(" ")}
      confirmLabel={t("drafts.signOutConfirm")}
      danger
      {...(returnFocus
        ? {
            onCloseAutoFocus: (event: Event) => {
              event.preventDefault();
              returnFocus();
            },
          }
        : {})}
      onConfirm={async () => {
        setConfirming(null);
        await finish();
      }}
      onClose={() => {
        setConfirming(null);
        setSigningOut(false);
      }}
    />
  );
  return { requestSignOut, signOutDialog };
}
