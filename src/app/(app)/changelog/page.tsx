import type { Metadata } from "next";
import { requireUitvoerder } from "@/data/auth";
import { getChangelogEntries, groupChangelogByDate } from "@/data/changelog";
import styles from "./changelog.module.css";

export const metadata: Metadata = {
  title: "Changelog",
};

/** Format YYYY-MM-DD for Dutch display without timezone surprises. */
function formatChangelogDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return isoDate;
  return new Intl.DateTimeFormat("nl-NL", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(year, month - 1, day));
}

/**
 * Beheerder-only product changelog — manually curated ship notes,
 * not ticket activity. Non-uitvoerders are redirected by requireUitvoerder.
 * Same-day updates are grouped under one date heading.
 */
export default async function ChangelogPage() {
  await requireUitvoerder();
  const days = groupChangelogByDate(getChangelogEntries());

  return (
    <div className="page">
      <header className="page-header">
        <h1>Changelog</h1>
        <p>
          Productupdates in Ticketportaal. Handmatig bijgehouden voor
          Beheerders — geen ticketactiviteit.
        </p>
      </header>

      {days.length === 0 ? (
        <p className={styles.empty}>Nog geen changelog-items.</p>
      ) : (
        <ol className={styles.list}>
          {days.map((day) => (
            <li key={day.date} className={styles.day}>
              <time className={styles.date} dateTime={day.date}>
                {formatChangelogDate(day.date)}
              </time>
              <ul className={styles.dayEntries}>
                {day.entries.map((entry) => (
                  <li
                    key={`${entry.date}-${entry.title}`}
                    className={styles.item}
                  >
                    <h2 className={styles.title}>{entry.title}</h2>
                    <p className={styles.description}>{entry.description}</p>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
