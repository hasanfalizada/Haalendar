// +++===+++ 2026-12-03 — Hasan Alizada — HAAL-218. The sound of a reminder that comes while the app is open (D-139):
// Kenney's glass_004 (CC0, public/sounds/LICENSE.txt), once for the reminders that come together, when the setting
// `reminder_sound` is on. Browsers play sound only after the user has touched the page: the first touch or key plays
// it silently once, which lets iOS Safari play it later; a sound the browser still refuses is left out quietly.
import { log } from "@/lib/log";

export const REMINDER_SOUND_URL = "/sounds/reminder.wav";

let audio: HTMLAudioElement | null = null;

function element(): HTMLAudioElement | null {
  if (typeof Audio === "undefined") return null;
  audio ??= new Audio(REMINDER_SOUND_URL);
  audio.preload = "auto";
  return audio;
}

/** Plays the reminder sound; false when the browser refused (no touch on the page yet) or cannot play it. */
export async function playReminderSound(): Promise<boolean> {
  const sound = element();
  if (!sound) return false;
  try {
    sound.muted = false;
    sound.currentTime = 0;
    await sound.play();
    return true;
  } catch (error) {
    log.debug("reminder_sound_refused", { reason: error instanceof Error ? error.name : "unknown" });
    return false;
  }
}

/** Once, on the first touch, click or key: plays the sound muted, so the browser allows it from then on. */
export function unlockReminderSound(): () => void {
  const events = ["pointerdown", "keydown"] as const;
  const unlock = () => {
    stop();
    const sound = element();
    if (!sound) return;
    sound.muted = true;
    // Older browsers (and test DOMs) return nothing from play().
    const started = sound.play() as Promise<void> | undefined;
    if (!started) {
      sound.muted = false;
      return;
    }
    started.then(
      () => {
        sound.pause();
        sound.currentTime = 0;
        sound.muted = false;
      },
      () => {
        sound.muted = false;
      },
    );
  };
  const stop = () => {
    for (const name of events) window.removeEventListener(name, unlock, true);
  };
  for (const name of events) window.addEventListener(name, unlock, true);
  return stop;
}

/** For tests: forget the element. */
export function resetReminderSound(): void {
  audio = null;
}
