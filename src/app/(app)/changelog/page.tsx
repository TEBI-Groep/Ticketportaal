import type { Metadata } from "next";
import { requireUitvoerder } from "@/data/auth";
import { getChangelogEntries } from "@/data/changelog";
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
 */
export default async function ChangelogPage() {
  await requireUitvoerder();
  const entries = getChangelogEntries();

  return (
    <div className="page">
      <header className="page-header">
        <h1>Changelog</h1>
        <p>
          Productupdates in Ticketportaal. Handmatig bijgehouden voor
          Beheerders — geen ticketactiviteit.
        </p>
      </header>

      {entries.length === 0 ? (
        <p className={styles.empty}>Nog geen changelog-items.</p>
      ) : (
        <ol className={styles.list}>
          {entries.map((entry) => (
            <li key={`${entry.date}-${entry.title}`} className={styles.item}>
              <time className={styles.date} dateTime={entry.date}>
                {formatChangelogDate(entry.date)}
              </time>
              <h2 className={styles.title}>{entry.title}</h2>
              <p className={styles.description}>{entry.description}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
