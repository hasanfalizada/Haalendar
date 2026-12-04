// +++===+++ 2026-12-04 12:00 +04 — Hasan Alizada — HAAL-227 (D-144). The banner of a new release, for administrators
// only: the new and the running version, what changed (the release page) and how to upgrade (the guide). Closed per
// account until the next version; a release with security fixes has no Close and stays until the upgrade.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpCircle, ShieldAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { adminDismissUpdate } from "@/api/generated/sdk.gen";
import { showsNotice, updateKey, updateQuery } from "@/api/update";
import { runWrite } from "@/api/write";
import { UPGRADE_GUIDE_URL } from "@/lib/about";
import { cn } from "@/lib/utils";

export function UpdateBanner({ isAdmin }: { isAdmin: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data } = useQuery({ ...updateQuery, enabled: isAdmin });
  if (!isAdmin || !showsNotice(data)) return null;
  const { latest, security } = data;

  async function close() {
    const result = await runWrite({
      name: "update_notice_dismiss",
      run: () => adminDismissUpdate({ body: { version: latest } }),
      success: t("update.closed", { latest }),
    });
    if (result.ok) queryClient.setQueryData(updateKey, { ...data, dismissed: true });
    else await queryClient.invalidateQueries({ queryKey: updateKey });
  }

  const Icon = security ? ShieldAlert : ArrowUpCircle;
  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-2 px-4 py-2 text-[13px]",
        security ? "bg-warn-bg text-warn-fg" : "bg-primary-tint text-fg",
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="flex-1">
        {t(security ? "update.bannerSecurity" : "update.banner", { latest, current: data.current })}{" "}
        {data.release_url ? (
          <a className="underline" href={data.release_url} target="_blank" rel="noopener noreferrer">
            {t("update.whatChanged")}
          </a>
        ) : null}
        {data.release_url ? " · " : null}
        <a className="underline" href={UPGRADE_GUIDE_URL} target="_blank" rel="noopener noreferrer">
          {t("update.howTo")}
        </a>
      </span>
      {security ? null : (
        <button
          type="button"
          className="-m-1 rounded-sm p-1 hover:bg-black/5"
          aria-label={t("update.close")}
          title={t("update.close")}
          onClick={() => void close()}
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
    </div>
  );
}
