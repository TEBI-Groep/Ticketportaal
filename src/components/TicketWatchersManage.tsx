"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  addWatcherAction,
  removeWatcherAction,
} from "@/app/actions/watchers";
import type { TicketWatcher } from "@/data/watchers";
import type { User } from "@/lib/types";
import styles from "./TicketWatchersManage.module.css";

interface TicketWatchersManageProps {
  ticketId: string;
  initialWatchers: TicketWatcher[];
  /** Active users the Beheerder can pick from (same pool as melder). */
  candidates: User[];
}

/** Short Dutch label for watcher reason. */
function reasonLabel(reason: string): string | null {
  if (reason === "melder") return "melder";
  return null;
}

/**
 * Beheerder-only: list ticket volgers and add/remove other users.
 * Self-follow via the bell stays available separately.
 */
export function TicketWatchersManage({
  ticketId,
  initialWatchers,
  candidates,
}: TicketWatchersManageProps) {
  const router = useRouter();
  const [watchers, setWatchers] = useState(initialWatchers);
  // Keep local list in sync when server props refresh (avoid useEffect setState).
  const [prevInitial, setPrevInitial] = useState(initialWatchers);
  if (initialWatchers !== prevInitial) {
    setPrevInitial(initialWatchers);
    setWatchers(initialWatchers);
  }
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState("");

  const watchingIds = new Set(watchers.map((w) => w.userId));
  const addable = candidates.filter(
    (u) => u.actief && !watchingIds.has(u.id),
  );

  function addWatcher(userId: string) {
    if (!userId || pending) return;
    setError(null);
    startTransition(async () => {
      const result = await addWatcherAction(ticketId, userId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setWatchers(result.watchers);
      setPick("");
      router.refresh();
    });
  }

  function removeWatcher(userId: string) {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const result = await removeWatcherAction(ticketId, userId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setWatchers(result.watchers);
      router.refresh();
    });
  }

  return (
    <div className={styles.wrap}>
      {watchers.length > 0 ? (
        <ul className={styles.list}>
          {watchers.map((w) => {
            const tag = reasonLabel(w.reason);
            return (
              <li key={w.userId} className={styles.item}>
                <span className={styles.name}>
                  {w.naam}
                  {tag ? <span className={styles.reason}>({tag})</span> : null}
                </span>
                <button
                  type="button"
                  className={styles.removeBtn}
                  disabled={pending}
                  onClick={() => removeWatcher(w.userId)}
                  aria-label={`Verwijder ${w.naam} als volger`}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={styles.empty}>Nog geen volgers.</p>
      )}

      <div className={styles.compose}>
        <select
          className={`select-input ${styles.select}`}
          value={pick}
          disabled={pending || addable.length === 0}
          aria-label="Volger toevoegen"
          onChange={(e) => {
            const next = e.target.value;
            setPick(next);
            if (next) addWatcher(next);
          }}
        >
          <option value="">
            {addable.length === 0
              ? "Geen gebruikers om toe te voegen"
              : "Volger toevoegen…"}
          </option>
          {addable.map((u) => (
            <option key={u.id} value={u.id}>
              {u.afdeling ? `${u.naam} · ${u.afdeling}` : u.naam}
            </option>
          ))}
        </select>
        <p className={styles.hint}>
          Volgers krijgen updates over dit ticket (zoals e-mail later).
        </p>
      </div>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
