// +++===+++ 2026-12-04 12:00 +04 — Hasan Alizada — HAAL-227 (D-144). The update check on the admin page: the running
// and the latest version, when it was checked, why the last check failed, and "Check now".
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { adminCheckUpdate } from "@/api/generated/sdk.gen";
import { updateKey, updateQuery } from "@/api/update";
import { runWrite } from "@/api/write";
import { Button } from "@/components/ui/button";
import { UPGRADE_GUIDE_URL } from "@/lib/about";
import { useInstantFormat } from "@/lib/datetime";

export function UpdateCard() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const format = useInstantFormat();
  const { data } = useQuery(updateQuery);
  const [busy, setBusy] = useState(false);
  if (!data) return null;

  async function checkNow() {
    setBusy(true);
    const result = await runWrite({
      name: "update_check_now",
      run: () => adminCheckUpdate(),
      // The card shows the result; a failed request to the release server is in its `error`, not a failure here.
      success: (found) =>
        found.error
          ? { failure: t("update.error", { reason: found.error }) }
          : found.available && found.latest
            ? t(found.security ? "update.availableSecurity" : "update.available", { latest: found.latest })
            : t("update.upToDate"),
    });
    if (result.ok) queryClient.setQueryData(updateKey, result.data);
    setBusy(false);
  }

  const state = !data.enabled
    ? t("update.off")
    : data.available && data.latest
      ? t(data.security ? "update.availableSecurity" : "update.available", { latest: data.latest })
      : data.latest
        ? t("update.upToDate")
        : t("update.notYet");
  return (
    <section aria-labelledby="update-title" className="mx-4 mt-3 rounded-sm border border-line p-3">
      <div className="flex flex-col gap-2 md:flex-row md:items-start">
        <div className="flex flex-1 flex-col gap-1">
          <h2 id="update-title" className="text-[11px] font-semibold tracking-wider text-muted uppercase">
            {t("update.title")}
          </h2>
          <p className="text-[13px]">
            {t("update.running", { current: data.current })} {state}
            {data.available && data.release_url ? (
              <>
                {" "}
                <a className="underline" href={data.release_url} target="_blank" rel="noopener noreferrer">
                  {t("update.whatChanged")}
                </a>
                {" · "}
                <a className="underline" href={UPGRADE_GUIDE_URL} target="_blank" rel="noopener noreferrer">
                  {t("update.howTo")}
                </a>
              </>
            ) : null}
          </p>
          {data.checked_at ? (
            <p className="text-xs text-muted">{t("update.checkedAt", { when: format.instant(data.checked_at) })}</p>
          ) : null}
          {data.error ? <p className="text-xs text-warn-fg">{t("update.error", { reason: data.error })}</p> : null}
        </div>
        {data.enabled ? (
          <Button disabled={busy} onClick={() => void checkNow()}>
            {busy ? t("update.checking") : t("update.checkNow")}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
