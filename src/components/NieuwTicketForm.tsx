"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FormEvent,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useTransition,
} from "react";
import { searchSimilarTicketsAction } from "@/app/actions/search";
import { createTicketAction } from "@/app/actions/tickets";
import { FormatToolbar } from "@/components/FormatToolbar";
import { SimilarTickets } from "@/components/SimilarTickets";
import {
  allowedTicketBedrijven,
  BEDRIJF_LABEL,
  forcesBedrijfsbreed,
  TICKET_BEDRIJVEN,
  type TicketBedrijf,
  type UserBedrijf,
} from "@/lib/bedrijf";
import {
  PRIORITY_LABEL,
  SIZE_OPTIONS,
  STATUS_LABEL,
  SYSTEM_OPTIONS,
  TYPE_LABEL,
} from "@/lib/labels";
import { uploadTicketAttachment } from "@/lib/upload-attachment";
import type {
  Ticket,
  TicketPriority,
  TicketSize,
  TicketStatus,
  TicketSystem,
  TicketType,
  User,
} from "@/lib/types";

interface NieuwTicketFormProps {
  departments: string[];
  /** Pre-check the creator's departments when present. */
  defaultAfdelingen?: string[];
  /** Default company from the creator's profile. */
  defaultBedrijf?: UserBedrijf;
  canCreate: boolean;
  /** Beheerder sees full IT fields at create time. */
  isBeheerder?: boolean;
  /** Signed-in user id — default melder when Beheerder creates. */
  currentUserId?: string;
  /** Active users for melder select (Beheerder only). */
  melders?: User[];
  /** Active Beheerders for eigenaar select. */
  uitvoerders?: User[];
}

/**
 * Create-ticket form — persists via Supabase when the user may create.
 * Onderwerp triggers a similar-ticket search to reduce duplicates.
 * Beheerders get the full IT field set (status, melder, eigenaar, …).
 */
export function NieuwTicketForm({
  departments,
  defaultAfdelingen = [],
  defaultBedrijf = "TEBI",
  canCreate,
  isBeheerder = false,
  currentUserId = "",
  melders = [],
  uitvoerders = [],
}: NieuwTicketFormProps) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [onderwerp, setOnderwerp] = useState("");
  // Controlled so FormatToolbar can wrap selection with ** / *.
  const [omschrijving, setOmschrijving] = useState("");
  const [systeem, setSysteem] = useState<TicketSystem>("Netsuite");
  // Controlled so we can warn when the user picks Spoed.
  const [prioriteit, setPrioriteit] = useState<TicketPriority>("laag");
  const [afdelingen, setAfdelingen] = useState<string[]>(() =>
    defaultAfdelingen.filter((a) => departments.includes(a)),
  );
  const [bedrijf, setBedrijf] = useState<TicketBedrijf>(defaultBedrijf);
  // Beheerder-only controlled fields (defaults match post-create empty state).
  const [status, setStatus] = useState<TicketStatus>("nieuw");
  const [melderId, setMelderId] = useState(currentUserId);
  const [eigenaarId, setEigenaarId] = useState("");
  const [streefdatum, setStreefdatum] = useState("");
  const [omvang, setOmvang] = useState<TicketSize | "">("");
  const [oplossing, setOplossing] = useState("");
  const [similar, setSimilar] = useState<Ticket[]>([]);
  const [searchPending, startSearch] = useTransition();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const omschrijvingRef = useRef<HTMLTextAreaElement>(null);
  const lockedBedrijfsbreed = forcesBedrijfsbreed(afdelingen);
  // Managers: own + Bedrijfsbreed. Beheerder: full TEBI/VK/SPL/Bedrijfsbreed.
  const bedrijfOptions = isBeheerder
    ? [...TICKET_BEDRIJVEN]
    : allowedTicketBedrijven(defaultBedrijf);

  const runSimilarSearch = useEffectEvent(
    (query: string, system: TicketSystem) => {
      if (query.trim().length < 3) {
        setSimilar([]);
        return;
      }
      startSearch(async () => {
        const results = await searchSimilarTicketsAction(query, system);
        setSimilar(results);
      });
    },
  );

  useEffect(() => {
    const handle = window.setTimeout(() => {
      runSimilarSearch(onderwerp, systeem);
    }, 300);
    return () => window.clearTimeout(handle);
  }, [onderwerp, systeem]);

  // Keep melder default in sync if the page hydrates currentUserId late.
  useEffect(() => {
    if (isBeheerder && currentUserId && !melderId) {
      setMelderId(currentUserId);
    }
  }, [isBeheerder, currentUserId, melderId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreate || submitting) return;

    setError(null);
    setSubmitting(true);

    // Keep a stable form ref — currentTarget is null after awaits.
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    const prive = form.get("prive") === "on";
    const files = fileInputRef.current?.files
      ? Array.from(fileInputRef.current.files)
      : [];

    try {
      const result = await createTicketAction({
        type: String(form.get("type") ?? "wijziging") as TicketType,
        systeem: String(form.get("systeem") ?? "Netsuite") as TicketSystem,
        onderwerp: String(form.get("onderwerp") ?? ""),
        omschrijving,
        afdelingen,
        // User-selected Prioriteit (default Laag); Impact is no longer collected.
        prioriteit,
        prive,
        bedrijf: lockedBedrijfsbreed ? "bedrijfsbreed" : bedrijf,
        // Beheerder-only extras — server ignores these for managers.
        ...(isBeheerder
          ? {
              status,
              melderId: melderId || currentUserId,
              eigenaarId: eigenaarId || null,
              streefdatum: streefdatum || null,
              omvang: omvang || null,
              oplossingSamenvatting: oplossing.trim() || null,
            }
          : {}),
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }

      // Optional bijlagen after the ticket exists (signed Storage upload).
      for (const file of files) {
        const uploaded = await uploadTicketAttachment(result.id, file);
        if (!uploaded.ok) {
          setError(
            `Ticket is aangemaakt, maar bijlage "${file.name}" mislukte: ${uploaded.error}`,
          );
          // Still leave the create form so the user can open the ticket.
          router.replace(`/ticket/${result.id}`);
          return;
        }
      }

      // Reset controlled fields so a soft-nav glitch does not leave a filled form.
      setOnderwerp("");
      setOmschrijving("");
      setSysteem("Netsuite");
      setPrioriteit("laag");
      setAfdelingen(
        defaultAfdelingen.filter((a) => departments.includes(a)),
      );
      setBedrijf(defaultBedrijf);
      setStatus("nieuw");
      setMelderId(currentUserId);
      setEigenaarId("");
      setStreefdatum("");
      setOmvang("");
      setOplossing("");
      setSimilar([]);
      if (fileInputRef.current) fileInputRef.current.value = "";
      formEl.reset();

      // replace (no refresh race) — avoids staying on /ticket/nieuw with Bezig…
      router.replace(`/ticket/${result.id}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Ticket aanmaken mislukt.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (!canCreate) {
    return (
      <div className="empty-state">
        <p>
          Alleen managers en uitvoerders (IT) mogen tickets aanmaken. Vraag je
          manager of IT om een ticket in te dienen.
        </p>
        <Link href="/netsuite" className="btn btn-secondary">
          Terug naar Netsuite
        </Link>
      </div>
    );
  }

  return (
    <form className="form-stack form-stack-wide" onSubmit={handleSubmit}>
      <fieldset className="form-field" style={{ border: 0 }}>
        <legend
          style={{
            fontWeight: 600,
            fontSize: "0.875rem",
            color: "var(--ink-soft)",
          }}
        >
          Type
        </legend>
        <div className="segmented">
          {(Object.keys(TYPE_LABEL) as TicketType[]).map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="type"
                value={value}
                defaultChecked={value === "wijziging"}
                required
              />
              {TYPE_LABEL[value]}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="form-field">
        <label htmlFor="systeem">Systeem</label>
        <select
          id="systeem"
          name="systeem"
          className="select-input"
          required
          value={systeem}
          onChange={(e) => setSysteem(e.target.value as TicketSystem)}
        >
          {SYSTEM_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </div>

      <div className="form-field">
        <label htmlFor="onderwerp">Onderwerp</label>
        <input
          id="onderwerp"
          name="onderwerp"
          className="text-input"
          required
          maxLength={120}
          placeholder="Korte, duidelijke titel"
          value={onderwerp}
          onChange={(e) => setOnderwerp(e.target.value)}
        />
        <SimilarTickets
          tickets={similar}
          query={onderwerp}
          loading={searchPending}
        />
      </div>

      <div className="form-field">
        <label htmlFor="omschrijving">Omschrijving</label>
        {/* Lightweight **bold** / *italic* — no heavy rich-text editor. */}
        <FormatToolbar
          value={omschrijving}
          onChange={setOmschrijving}
          textareaRef={omschrijvingRef}
        />
        <textarea
          id="omschrijving"
          name="omschrijving"
          ref={omschrijvingRef}
          className="textarea-input"
          required
          value={omschrijving}
          onChange={(e) => setOmschrijving(e.target.value)}
          placeholder="Wat gebeurt er, wat verwacht je, wie heeft er last van?"
        />
      </div>

      <div className="form-field">
        <label htmlFor="bedrijf">Bedrijf</label>
        <select
          id="bedrijf"
          className="select-input"
          required
          value={lockedBedrijfsbreed ? "bedrijfsbreed" : bedrijf}
          disabled={lockedBedrijfsbreed}
          onChange={(e) => setBedrijf(e.target.value as TicketBedrijf)}
        >
          {bedrijfOptions.map((option) => (
            <option key={option} value={option}>
              {BEDRIJF_LABEL[option]}
            </option>
          ))}
        </select>
        {lockedBedrijfsbreed ? (
          <p className="form-hint">
            IT, Marketing, Administratie, Directie, HR en Infra zijn altijd
            Bedrijfsbreed.
          </p>
        ) : isBeheerder ? (
          <p className="form-hint">
            Beheerder mag TEBI, VK, SPL of Bedrijfsbreed kiezen.
          </p>
        ) : (
          <p className="form-hint">
            Alleen {defaultBedrijf} of Bedrijfsbreed (zichtbaar voor TEBI, VK en
            SPL).
          </p>
        )}
      </div>

      <fieldset className="form-field" style={{ border: 0, padding: 0 }}>
        <legend style={{ fontWeight: 600, marginBottom: "0.35rem" }}>
          Afdelingen
        </legend>
        <p className="form-hint" style={{ marginTop: 0 }}>
          Kies één of meer afdelingen die bij dit ticket horen.
          {afdelingen.length > 0
            ? ` Jouw afdeling(en) staan standaard aan.`
            : null}
        </p>
        <div
          style={{
            display: "grid",
            gap: "0.35rem",
            gridTemplateColumns: "repeat(auto-fill, minmax(10rem, 1fr))",
          }}
        >
          {departments.map((afdeling) => (
            <label
              key={afdeling}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.4rem",
                fontSize: "0.95rem",
              }}
            >
              <input
                type="checkbox"
                checked={afdelingen.includes(afdeling)}
                onChange={() => {
                  setAfdelingen((prev) =>
                    prev.includes(afdeling)
                      ? prev.filter((a) => a !== afdeling)
                      : [...prev, afdeling],
                  );
                }}
              />
              {afdeling}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="form-field">
        <label htmlFor="prioriteit">Prioriteit</label>
        <select
          id="prioriteit"
          name="prioriteit"
          className="select-input"
          required
          value={prioriteit}
          onChange={(e) => setPrioriteit(e.target.value as TicketPriority)}
        >
          {/* Laag first (default) — same order as before Spoed warning UX. */}
          {(["laag", "gemiddeld", "hoog", "spoed"] as TicketPriority[]).map(
            (value) => (
              <option key={value} value={value}>
                {PRIORITY_LABEL[value]}
              </option>
            ),
          )}
        </select>
        <p className="form-hint" style={{ marginBottom: 0 }}>
          Kies hoe dringend dit ticket is. Standaard staat Laag geselecteerd.
        </p>
        {/* Spoed is reserved for genuine urgent cases — make that unmistakable. */}
        {prioriteit === "spoed" ? (
          <p
            role="alert"
            style={{
              margin: "0.65rem 0 0",
              padding: "0.65rem 0.75rem",
              borderRadius: "var(--radius-sm)",
              background: "var(--spoed-soft)",
              color: "var(--spoed)",
              fontSize: "0.875rem",
              fontWeight: 600,
              lineHeight: 1.4,
            }}
          >
            Let op: Spoed is alleen voor échte spoedgevallen — werk ligt stil of
            er is acute bedrijfsschade. Kies anders Hoog of lager.
          </p>
        ) : null}
      </div>

      <label
        className="form-field"
        style={{
          display: "flex",
          alignItems: "flex-start",
          gap: "0.5rem",
          cursor: "pointer",
        }}
      >
        <input
          type="checkbox"
          name="prive"
          style={{ marginTop: "0.2rem" }}
        />
        <span>
          <strong>Privé</strong>
          <span className="form-hint" style={{ display: "block", margin: 0 }}>
            Alleen jij (als melder) en IT zien dit ticket — niet op de
            ranglijst, niet voor leidinggevenden.
          </span>
        </span>
      </label>

      {/* Extra IT fields — same set Beheerder can edit after create. */}
      {isBeheerder ? (
        <fieldset
          className="form-field"
          style={{
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm)",
            padding: "0.85rem 1rem 1rem",
          }}
        >
          <legend
            style={{
              fontWeight: 700,
              fontSize: "0.875rem",
              paddingInline: "0.35rem",
            }}
          >
            Beheerder-velden
          </legend>
          <p className="form-hint" style={{ marginTop: 0 }}>
            Zelfde velden als op ticketdetail — optioneel bij aanmaken.
          </p>

          <div
            style={{
              display: "grid",
              gap: "0.85rem",
              gridTemplateColumns: "repeat(auto-fill, minmax(14rem, 1fr))",
            }}
          >
            <div className="form-field" style={{ margin: 0 }}>
              <label htmlFor="status">Status</label>
              <select
                id="status"
                className="select-input"
                value={status}
                onChange={(e) => setStatus(e.target.value as TicketStatus)}
              >
                {(Object.keys(STATUS_LABEL) as TicketStatus[]).map((value) => (
                  <option key={value} value={value}>
                    {STATUS_LABEL[value]}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field" style={{ margin: 0 }}>
              <label htmlFor="melder">Melder</label>
              <select
                id="melder"
                className="select-input"
                required
                value={melderId}
                onChange={(e) => setMelderId(e.target.value)}
              >
                {melders.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.afdeling ? `${u.naam} · ${u.afdeling}` : u.naam}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field" style={{ margin: 0 }}>
              <label htmlFor="eigenaar">Eigenaar</label>
              <select
                id="eigenaar"
                className="select-input"
                value={eigenaarId}
                onChange={(e) => setEigenaarId(e.target.value)}
              >
                <option value="">Nog niet geclaimd</option>
                {uitvoerders.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.naam}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field" style={{ margin: 0 }}>
              <label htmlFor="streefdatum">Streefdatum</label>
              <input
                id="streefdatum"
                type="date"
                className="text-input"
                value={streefdatum}
                onChange={(e) => setStreefdatum(e.target.value)}
              />
            </div>

            <div className="form-field" style={{ margin: 0 }}>
              <label htmlFor="omvang">Omvang</label>
              <select
                id="omvang"
                className="select-input"
                value={omvang}
                onChange={(e) =>
                  setOmvang(e.target.value as TicketSize | "")
                }
              >
                <option value="">—</option>
                {SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-field" style={{ marginTop: "0.85rem", marginBottom: 0 }}>
            <label htmlFor="oplossing">Oplossing</label>
            <textarea
              id="oplossing"
              className="textarea-input"
              rows={3}
              placeholder="Optioneel — oplossingsamenvatting bij aanmaken"
              value={oplossing}
              onChange={(e) => setOplossing(e.target.value)}
            />
          </div>
        </fieldset>
      ) : null}

      <div className="form-field">
        <label htmlFor="bijlagen">Bijlagen (optioneel)</label>
        <input
          id="bijlagen"
          ref={fileInputRef}
          type="file"
          multiple
          accept=".jpg,.jpeg,.png,.gif,.webp,.heic,.heif,.pdf,.doc,.docx,.xls,.xlsx,.xlsm,.csv,image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel.sheet.macroEnabled.12,text/csv"
        />
        <p className="form-hint" style={{ marginBottom: 0 }}>
          Max. 10 MB per bestand — JPG, PNG, GIF, WebP, HEIC, PDF, Word, Excel
          (xls/xlsx/xlsm) of CSV.
        </p>
      </div>

      {error ? (
        <p role="alert" style={{ color: "var(--danger, #b42318)" }}>
          {error}
        </p>
      ) : null}

      <div className="form-actions">
        <Link href="/netsuite" className="btn btn-secondary">
          Annuleren
        </Link>
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? "Bezig…" : "Ticket indienen"}
        </button>
      </div>
    </form>
  );
}
