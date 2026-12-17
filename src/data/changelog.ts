/**
 * Manually curated product changelog for Beheerders.
 * Add a new entry at the top when shipping a notable Ticketportaal change
 * (not ticket activity). Keep descriptions short and user-facing.
 */

export type ChangelogEntry = {
  /** ISO date (YYYY-MM-DD) of the ship / merge. */
  date: string;
  /** Short headline shown as the entry title. */
  title: string;
  /** One or two sentences describing what changed for Beheerders. */
  description: string;
};

/**
 * Newest first. Seeded with recent Fase 2 / Netsuite / links work.
 * Habit: every notable product PR should add an entry here (same PR or
 * immediately after merge) so /changelog stays current for Beheerders.
 */
export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    date: "2026-12-17",
    title: "Bijlagen in update-mails",
    description:
      "E-mails over Updates & vragen bevatten nu de bijlagen van die update: als echte e-mailbijlage wanneer ze in de Missive-limiet passen, anders als downloadlink (7 dagen geldig).",
  },
  {
    date: "2026-12-07",
    title: "Tickettitel in meldingenbel",
    description:
      "Bij elke melding staat nu ook de tickettitel (onderwerp) compact naast het ticketnummer, met ellipsis bij lange titels. De previewtekst van de melding blijft goed leesbaar.",
  },
  {
    date: "2026-12-07",
    title: "Ticketnummer in meldingenbel",
    description:
      "In de meldingenlijst van de bel staat het ticketnummer (TP-…) vóór de datum, zodat je sneller ziet om welk ticket het gaat. De previewtekst blijft ongewijzigd.",
  },
  {
    date: "2026-12-02",
    title: "Langere tekst in update-mails",
    description:
      "E-mails over Updates & vragen bevatten nu de (bijna) volledige update-tekst in plaats van alleen de korte preview uit de meldingenbel.",
  },
  {
    date: "2026-12-02",
    title: "Volger (melder) volgt melder-wijziging",
    description:
      "Als de melder van een ticket wijzigt, verdwijnt de oude melder als auto-volger en komt de nieuwe melder in de Volgers-lijst met label (melder).",
  },
  {
    date: "2026-12-02",
    title: "Volgers toevoegen op ticketdetail",
    description:
      "Beheerders beheren volgers via een compacte, standaard ingeklapte sectie onder Interne notities. Niet-Beheerders blijven zichzelf volgen via de bel.",
  },
  {
    date: "2026-12-01",
    title: "Meldingenbel toont actuele inbox",
    description:
      "De meldingenlijst wordt opnieuw geladen bij het openen van de bel, zodat een ongelezen-badge niet meer bij een lege “Nog geen meldingen”-lijst blijft hangen tot een paginaverversing.",
  },
  {
    date: "2026-12-01",
    title: "Vet en cursief in omschrijving",
    description:
      "In de ticketomschrijving kun je tekst vet (**tekst**) of cursief (*tekst*) maken via de knoppen of markdown. Opmaak wordt veilig getoond bij aanmaken, bewerken en bekijken.",
  },
  {
    date: "2026-12-01",
    title: "Volledig ticket aanmaken voor Beheerders",
    description:
      "Bij Ticket aanmaken kunnen Beheerders direct status, melder, eigenaar, streefdatum, omvang, oplossing en elk bedrijf invullen — dezelfde velden als op ticketdetail. Tickets namens een andere melder worden niet meer geblokkeerd door RLS.",
  },
  {
    date: "2026-11-30",
    title: "Klikbare links in updates en notities",
    description:
      "Geplakte website-URL’s (http/https en www.) in Updates & vragen en Interne notities zijn nu aanklikbaar en openen in een nieuw tabblad.",
  },
  {
    date: "2026-11-30",
    title: "Changelog-pagina voor Beheerders",
    description:
      "Nieuwe /changelog-pagina in de navigatie (alleen Beheerder) met handmatig bijgehouden productupdates van Ticketportaal.",
  },
  {
    date: "2026-11-30",
    title: "Netsuite verbergt IT-only tickets",
    description:
      "Tickets die alleen bij afdeling IT horen verschijnen niet meer op de Netsuite-pagina. Tickets met IT plus een andere afdeling blijven zichtbaar.",
  },
  {
    date: "2026-11-27",
    title: "Hoofd- en onderliggende tickets koppelen",
    description:
      "Beheerders kunnen onder Interne notities een hoofdticket of onderliggend ticket koppelen. Een ticket mag maximaal één hoofdticket hebben.",
  },
  {
    date: "2026-11-27",
    title: "Gerelateerde en dubbele tickets",
    description:
      "Op ticketdetail (Interne notities) kun je tickets als gerelateerd of als duplicaat markeren, compact en alleen voor Beheerders.",
  },
  {
    date: "2026-11-27",
    title: "Bijlagen bij Updates & vragen",
    description:
      "Bij een update of vraag kun je bestanden meesturen. Die bijlagen verschijnen ook in de ticket-Bijlagen sectie.",
  },
  {
    date: "2026-11-27",
    title: "Verlopen streefdatum in ticketlijsten",
    description:
      "Rijen met een streefdatum in het verleden krijgen een zachte rode tint. Afgeronde en afgewezen tickets worden niet meer rood getoond.",
  },
  {
    date: "2026-11-26",
    title: "Tickets met inbound mail verwijderen",
    description:
      "Tickets die via Missive-mail comments hebben gekregen, kun je weer verwijderen zonder foreign-key fouten.",
  },
  {
    date: "2026-11-26",
    title: "Bedrijf, Infra en Netsuite-navigatie",
    description:
      "Bedrijf en Infra op tickets, meerdere afdelingen per gebruiker, en Netsuite als startpagina in de navigatie.",
  },
];

/** Returns changelog entries newest-first (source order is already newest-first). */
export function getChangelogEntries(): ChangelogEntry[] {
  return CHANGELOG_ENTRIES;
}

export type ChangelogDayGroup = {
  date: string;
  entries: ChangelogEntry[];
};

/**
 * Collapse entries that share a calendar day into one group.
 * Preserves newest-first order of both days and items within a day.
 */
export function groupChangelogByDate(
  entries: ChangelogEntry[] = CHANGELOG_ENTRIES,
): ChangelogDayGroup[] {
  const groups: ChangelogDayGroup[] = [];
  for (const entry of entries) {
    const last = groups[groups.length - 1];
    if (last && last.date === entry.date) {
      last.entries.push(entry);
    } else {
      groups.push({ date: entry.date, entries: [entry] });
    }
  }
  return groups;
}
