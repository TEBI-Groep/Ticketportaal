"use server";

import { revalidatePath } from "next/cache";
import { requireActiveUserAction } from "@/data/auth";
import { createClient } from "@/lib/supabase/server";
import { ATTACHMENTS_BUCKET } from "@/data/attachments";
import { flushPendingEmailDeliveries } from "@/data/mail";
import {
  notifyTicketUsers,
  resolveTicketNotifyRecipients,
} from "@/data/notifications";
import { getTicketById } from "@/data/tickets";
import {
  isAllowedCreateTicketBedrijf,
  isTicketBedrijf,
  resolveTicketBedrijf,
  type TicketBedrijf,
  type UserBedrijf,
} from "@/lib/bedrijf";
import { STATUS_LABEL } from "@/lib/labels";
import type {
  TicketImpact,
  TicketPriority,
  TicketSize,
  TicketStatus,
  TicketSystem,
  TicketType,
} from "@/lib/types";

export interface CreateTicketInput {
  onderwerp: string;
  omschrijving: string;
  afdelingen: string[];
  type: TicketType;
  systeem: TicketSystem;
  /** User-chosen priority on create (default laag in the form). */
  prioriteit: TicketPriority;
  /** Privé: hide from leidinggevenden (maps to vertrouwelijk). */
  prive?: boolean;
  /** Company scope; forced to Bedrijfsbreed for certain afdelingen. */
  bedrijf?: TicketBedrijf;
  /**
   * Beheerder-only extras (ignored for managers). Match IT detail fields
   * so uitvoerders can fill everything at create time.
   */
  status?: TicketStatus;
  melderId?: string;
  eigenaarId?: string | null;
  streefdatum?: string | null;
  omvang?: TicketSize | null;
  oplossingSamenvatting?: string | null;
}

/** Allowed create-time prioriteit values (rejects forged form input). */
const CREATE_PRIORITIES: readonly TicketPriority[] = [
  "laag",
  "gemiddeld",
  "hoog",
  "spoed",
];

/** Status values Beheerder may set on create (same set as IT edit). */
const CREATE_STATUSES: readonly TicketStatus[] = [
  "nieuw",
  "ingepland",
  "in_behandeling",
  "wacht_op_melder",
  "wacht_op_publicatie",
  "afgerond",
  "afgewezen",
];

/** Omvang values Beheerder may set on create. */
const CREATE_SIZES: readonly TicketSize[] = ["S", "M", "L", "XL", "XXL"];

/** Legacy Impact placeholder — column stays NOT NULL; UI no longer collects it. */
const LEGACY_IMPACT_PLACEHOLDER: TicketImpact = "wens";

export interface UpdateTicketItInput {
  id: string;
  type: TicketType;
  systeem: TicketSystem;
  status: TicketStatus;
  prioriteit: TicketPriority;
  eigenaarId: string | null;
  melderId: string;
  afdelingen: string[];
  streefdatum: string | null;
  omvang: TicketSize | null;
  oplossingSamenvatting: string | null;
  onderwerp?: string;
  omschrijving?: string;
  /** Privé: hide from leidinggevenden (maps to vertrouwelijk). */
  prive: boolean;
  /** Company scope; forced to Bedrijfsbreed for certain afdelingen. */
  bedrijf: TicketBedrijf;
}

/** Partial IT patch for blur-to-save inline editors (merged with current row). */
export type PatchTicketItInput = {
  id: string;
} & Partial<Omit<UpdateTicketItInput, "id">>;

function uniqueNames(names: string[]): string[] {
  return [
    ...new Set(
      names.map((n) => n.trim()).filter((n) => n.length > 0),
    ),
  ];
}

type SupabaseServer = Awaited<ReturnType<typeof createClient>>;

/**
 * After melder_id changes: drop stale reason=melder rows and ensure the
 * current melder is watching with reason "melder" (Volgers UI label).
 * Uses delete+insert (no UPDATE grant on ticket_watchers).
 */
async function syncMelderWatcherRow(
  supabase: SupabaseServer,
  ticketId: string,
  melderId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  // Anyone still tagged (melder) who is not the current melder.
  const { error: clearError } = await supabase
    .from("ticket_watchers")
    .delete()
    .eq("ticket_id", ticketId)
    .eq("reason", "melder")
    .neq("user_id", melderId);
  if (clearError) {
    return { ok: false, error: clearError.message };
  }

  const { data: existing, error: existingError } = await supabase
    .from("ticket_watchers")
    .select("user_id, reason")
    .eq("ticket_id", ticketId)
    .eq("user_id", melderId)
    .maybeSingle();
  if (existingError) {
    return { ok: false, error: existingError.message };
  }

  if (existing?.reason === "melder") {
    return { ok: true };
  }

  // Replace a manual row (or insert fresh) so the UI shows (melder).
  if (existing) {
    const { error: deleteError } = await supabase
      .from("ticket_watchers")
      .delete()
      .eq("ticket_id", ticketId)
      .eq("user_id", melderId);
    if (deleteError) {
      return { ok: false, error: deleteError.message };
    }
  }

  const { error: insertError } = await supabase.from("ticket_watchers").insert({
    ticket_id: ticketId,
    user_id: melderId,
    reason: "melder",
  });
  if (insertError) {
    return { ok: false, error: insertError.message };
  }

  return { ok: true };
}

async function resolveDepartmentIds(
  supabase: Awaited<ReturnType<typeof createClient>>,
  names: string[],
): Promise<{ ok: true; ids: string[] } | { ok: false; error: string }> {
  const unique = uniqueNames(names);
  if (unique.length === 0) {
    return { ok: false, error: "Kies minstens één afdeling." };
  }

  const { data: depts, error } = await supabase
    .from("departments")
    .select("id, naam")
    .in("naam", unique);

  if (error) {
    return { ok: false, error: error.message };
  }

  const byName = new Map((depts ?? []).map((d) => [d.naam, d.id]));
  const missing = unique.filter((n) => !byName.has(n));
  if (missing.length > 0) {
    return { ok: false, error: `Onbekende afdeling: ${missing.join(", ")}.` };
  }

  return { ok: true, ids: unique.map((n) => byName.get(n)!) };
}

function revalidateTicketPaths(id: string) {
  revalidatePath(`/ticket/${id}`);
  revalidatePath("/netsuite");
  revalidatePath("/ranglijst");
  revalidatePath("/werkvoorraad");
  revalidatePath("/spoed");
  revalidatePath("/mijn-tickets");
  revalidatePath("/overzicht");
  revalidatePath("/mijn-werk");
  revalidatePath("/afgerond");
}

export async function createTicketAction(
  input: CreateTicketInput,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const onderwerp = input.onderwerp.trim();
  const omschrijving = input.omschrijving.trim();
  if (!onderwerp || !omschrijving) {
    return { ok: false, error: "Onderwerp en omschrijving zijn verplicht." };
  }

  const gate = await requireActiveUserAction();
  if (!gate.ok) return gate;
  const user = gate.user;

  if (user.rol !== "manager" && user.rol !== "uitvoerder") {
    return {
      ok: false,
      error: "Alleen managers en uitvoerders mogen tickets aanmaken.",
    };
  }

  try {
    const supabase = await createClient();

    const depts = await resolveDepartmentIds(supabase, input.afdelingen);
    if (!depts.ok) return depts;

    // Prefer user-selected prioriteit; fall back to Laag if the value is invalid.
    const prioriteit = CREATE_PRIORITIES.includes(input.prioriteit)
      ? input.prioriteit
      : "laag";

    const isBeheerder = user.rol === "uitvoerder";
    const userBedrijf = (user.bedrijf as UserBedrijf) ?? "TEBI";

    // Managers: only own bedrijf or Bedrijfsbreed. Beheerder: any TEBI/VK/SPL/Bedrijfsbreed.
    if (isBeheerder) {
      if (input.bedrijf && !isTicketBedrijf(input.bedrijf)) {
        return { ok: false, error: "Ongeldig bedrijf." };
      }
    } else if (
      input.bedrijf &&
      !isAllowedCreateTicketBedrijf(
        input.bedrijf,
        userBedrijf,
        input.afdelingen,
      )
    ) {
      return {
        ok: false,
        error: "Je mag alleen je eigen bedrijf of Bedrijfsbreed kiezen.",
      };
    }
    const bedrijf = resolveTicketBedrijf(
      input.bedrijf,
      input.afdelingen,
      userBedrijf,
      { allowAnyBedrijf: isBeheerder },
    );

    // Beheerder may set melder / status / eigenaar / streefdatum / omvang / oplossing.
    let melderId = user.id;
    let status: TicketStatus = "nieuw";
    let eigenaarId: string | null = null;
    let streefdatum: string | null = null;
    let omvang: TicketSize | null = null;
    let oplossingSamenvatting: string | null = null;

    if (isBeheerder) {
      if (input.melderId) {
        const { data: melder } = await supabase
          .from("profiles")
          .select("id")
          .eq("id", input.melderId)
          .maybeSingle();
        if (!melder?.id) {
          return { ok: false, error: "Onbekende melder." };
        }
        melderId = melder.id;
      }

      if (input.status && CREATE_STATUSES.includes(input.status)) {
        status = input.status;
      }

      if (input.eigenaarId) {
        const { data: eigenaar } = await supabase
          .from("profiles")
          .select("id, rol")
          .eq("id", input.eigenaarId)
          .maybeSingle();
        if (!eigenaar?.id || eigenaar.rol !== "uitvoerder") {
          return { ok: false, error: "Eigenaar moet een Beheerder zijn." };
        }
        eigenaarId = eigenaar.id;
      } else {
        eigenaarId = null;
      }

      // Empty string / whitespace → null (cleared date).
      streefdatum = input.streefdatum?.trim() || null;
      omvang =
        input.omvang && CREATE_SIZES.includes(input.omvang)
          ? input.omvang
          : null;
      oplossingSamenvatting = input.oplossingSamenvatting?.trim() || null;
    }

    const { data, error } = await supabase
      .from("tickets")
      .insert({
        onderwerp,
        omschrijving,
        type: input.type,
        systeem: input.systeem,
        // Impact is retired in UX; write a neutral legacy value for NOT NULL.
        impact: LEGACY_IMPACT_PLACEHOLDER,
        prioriteit,
        melder_id: melderId,
        eigenaar_id: eigenaarId,
        status,
        streefdatum,
        omvang,
        oplossing_samenvatting: oplossingSamenvatting,
        vertrouwelijk: Boolean(input.prive),
        bedrijf,
      })
      .select("id, ticketnummer, onderwerp")
      .single();

    if (error || !data) {
      return { ok: false, error: error?.message ?? "Aanmaken mislukt." };
    }

    const { error: linkError } = await supabase.from("ticket_departments").insert(
      depts.ids.map((department_id) => ({
        ticket_id: data.id,
        department_id,
      })),
    );

    if (linkError) {
      await supabase.from("tickets").delete().eq("id", data.id);
      return { ok: false, error: linkError.message };
    }

    // Melder starts watching their own ticket (for update e-mails).
    await supabase.from("ticket_watchers").insert({
      ticket_id: data.id,
      user_id: melderId,
      reason: "melder",
    });

    // Ontvangstbevestiging for the melder (in-app + Missive mail when configured).
    await notifyTicketUsers({
      ticketId: data.id,
      recipientIds: [melderId],
      kind: "ticket_created",
      title: "Je ticket is aangemaakt",
      // No body — mail already shows ticketnummer · onderwerp.
      body: null,
      includeActor: true,
      payload: { actorId: user.id },
    });

    // Notify Beheerder when someone else is assigned as eigenaar on create.
    if (eigenaarId && eigenaarId !== user.id) {
      await notifyTicketUsers({
        ticketId: data.id,
        recipientIds: [eigenaarId],
        kind: "ticket_eigenaar_assigned",
        title: `${user.naam} maakte je eigenaar`,
        body:
          data.ticketnummer && data.onderwerp
            ? `${data.ticketnummer} · ${data.onderwerp}`
            : (data.ticketnummer ?? "Ticket"),
        payload: { actorId: user.id, actorNaam: user.naam },
      });
    }

    await flushPendingEmailDeliveries({ ticketId: data.id });

    revalidateTicketPaths(data.id);
    return { ok: true, id: data.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Aanmaken mislukt.",
    };
  }
}

/**
 * Save one or more IT fields without resubmitting the whole form.
 * Loads the current ticket, merges the patch, then reuses updateTicketItAction.
 */
export async function patchTicketItAction(
  input: PatchTicketItInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const current = await getTicketById(input.id);
  if (!current) {
    return { ok: false, error: "Ticket niet gevonden." };
  }

  return updateTicketItAction({
    id: input.id,
    type: input.type ?? current.type,
    systeem: input.systeem ?? current.systeem,
    status: input.status ?? current.status,
    prioriteit: input.prioriteit ?? current.prioriteit,
    eigenaarId:
      input.eigenaarId !== undefined
        ? input.eigenaarId
        : (current.eigenaarId ?? null),
    melderId: input.melderId ?? current.melderId,
    afdelingen: input.afdelingen ?? current.afdelingen,
    streefdatum:
      input.streefdatum !== undefined
        ? input.streefdatum
        : (current.streefdatum ?? null),
    omvang:
      input.omvang !== undefined ? input.omvang : (current.omvang ?? null),
    oplossingSamenvatting:
      input.oplossingSamenvatting !== undefined
        ? input.oplossingSamenvatting
        : (current.oplossingSamenvatting ?? null),
    onderwerp: input.onderwerp ?? current.onderwerp,
    omschrijving: input.omschrijving ?? current.omschrijving,
    prive: input.prive ?? current.prive,
    bedrijf: input.bedrijf ?? current.bedrijf,
  });
}

export async function updateTicketItAction(
  input: UpdateTicketItInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const gate = await requireActiveUserAction();
  if (!gate.ok) return gate;
  const user = gate.user;

  if (user.rol !== "uitvoerder") {
    return { ok: false, error: "Alleen uitvoerders mogen tickets bewerken." };
  }

  try {
    const supabase = await createClient();
    const profile = { rol: user.rol, naam: user.naam };

    if (!input.melderId) {
      return { ok: false, error: "Kies een melder." };
    }

    const depts = await resolveDepartmentIds(supabase, input.afdelingen);
    if (!depts.ok) return depts;

    const { data: melder } = await supabase
      .from("profiles")
      .select("id")
      .eq("id", input.melderId)
      .maybeSingle();
    if (!melder?.id) {
      return { ok: false, error: "Onbekende melder." };
    }

    // Snapshot before update so we can notify watchers on status change.
    const { data: before } = await supabase
      .from("tickets")
      .select("status, ticketnummer, onderwerp, melder_id, eigenaar_id, bedrijf")
      .eq("id", input.id)
      .maybeSingle();

    const userBedrijf = (user.bedrijf as UserBedrijf) ?? "TEBI";
    // Beheer may set any TEBI / VK / SPL / Bedrijfsbreed on the ticket.
    if (input.bedrijf && !isTicketBedrijf(input.bedrijf)) {
      return { ok: false, error: "Ongeldig bedrijf." };
    }
    const bedrijf = resolveTicketBedrijf(
      input.bedrijf,
      input.afdelingen,
      userBedrijf,
      { allowAnyBedrijf: true },
    );

    const patch: Record<string, unknown> = {
      type: input.type,
      systeem: input.systeem,
      status: input.status,
      prioriteit: input.prioriteit,
      eigenaar_id: input.eigenaarId,
      melder_id: input.melderId,
      streefdatum: input.streefdatum || null,
      omvang: input.omvang,
      oplossing_samenvatting: input.oplossingSamenvatting?.trim() || null,
      vertrouwelijk: Boolean(input.prive),
      bedrijf,
    };

    if (input.onderwerp !== undefined) {
      const onderwerp = input.onderwerp.trim();
      if (!onderwerp) {
        return { ok: false, error: "Onderwerp mag niet leeg zijn." };
      }
      patch.onderwerp = onderwerp;
    }
    if (input.omschrijving !== undefined) {
      const omschrijving = input.omschrijving.trim();
      if (!omschrijving) {
        return { ok: false, error: "Omschrijving mag niet leeg zijn." };
      }
      patch.omschrijving = omschrijving;
    }

    const { error } = await supabase
      .from("tickets")
      .update(patch)
      .eq("id", input.id);

    if (error) {
      return { ok: false, error: error.message };
    }

    // Keep volgers in sync: (melder) watcher must match tickets.melder_id.
    // Always run (idempotent) so earlier mismatches heal on the next IT save.
    const synced = await syncMelderWatcherRow(
      supabase,
      input.id,
      input.melderId,
    );
    if (!synced.ok) {
      return { ok: false, error: synced.error };
    }

    const { error: deleteError } = await supabase
      .from("ticket_departments")
      .delete()
      .eq("ticket_id", input.id);
    if (deleteError) {
      return { ok: false, error: deleteError.message };
    }

    const { error: insertError } = await supabase
      .from("ticket_departments")
      .insert(
        depts.ids.map((department_id) => ({
          ticket_id: input.id,
          department_id,
        })),
      );
    if (insertError) {
      return { ok: false, error: insertError.message };
    }

    let notified = false;
    const actorNaam = profile?.naam ?? "IT";
    const ticketLabel = before
      ? before.ticketnummer && before.onderwerp
        ? `${before.ticketnummer} · ${before.onderwerp}`
        : (before.ticketnummer ?? "Ticket")
      : "Ticket";

    // Notify subscribers when status changes (in-app + Missive mail).
    const previousStatus = before?.status as TicketStatus | undefined;
    if (before && previousStatus && previousStatus !== input.status) {
      const recipients = await resolveTicketNotifyRecipients(
        input.id,
        user.id,
        {
          melderId: input.melderId ?? before.melder_id,
          eigenaarId: input.eigenaarId ?? before.eigenaar_id,
        },
      );
      const inserted = await notifyTicketUsers({
        ticketId: input.id,
        recipientIds: recipients,
        kind: "ticket_status_changed",
        title: `${actorNaam} zette status op ${STATUS_LABEL[input.status]}`,
        // Status transition only — mail template already shows ticketnummer · onderwerp.
        body: `${STATUS_LABEL[previousStatus]} → ${STATUS_LABEL[input.status]}`,
        payload: {
          actorId: user.id,
          actorNaam,
          fromStatus: previousStatus,
          toStatus: input.status,
        },
      });
      if (inserted > 0) notified = true;
    }

    // Notify Beheerders when eigenaar is assigned or taken away.
    const previousEigenaarId = before?.eigenaar_id ?? null;
    const nextEigenaarId = input.eigenaarId ?? null;
    if (previousEigenaarId !== nextEigenaarId) {
      if (nextEigenaarId && nextEigenaarId !== user.id) {
        const inserted = await notifyTicketUsers({
          ticketId: input.id,
          recipientIds: [nextEigenaarId],
          kind: "ticket_eigenaar_assigned",
          title: `${actorNaam} maakte je eigenaar`,
          body: ticketLabel,
          payload: {
            actorId: user.id,
            actorNaam,
          },
        });
        if (inserted > 0) notified = true;
      }
      if (previousEigenaarId && previousEigenaarId !== user.id) {
        const inserted = await notifyTicketUsers({
          ticketId: input.id,
          recipientIds: [previousEigenaarId],
          kind: "ticket_eigenaar_removed",
          title: `${actorNaam} verwijderde je als eigenaar`,
          body: ticketLabel,
          payload: {
            actorId: user.id,
            actorNaam,
          },
        });
        if (inserted > 0) notified = true;
      }
    }

    if (notified) {
      revalidatePath("/", "layout");
      // Status-change deliveries (eigenaar kinds stay in-app only in Phase A).
      await flushPendingEmailDeliveries({ ticketId: input.id });
    }

    revalidateTicketPaths(input.id);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Opslaan mislukt.",
    };
  }
}

/**
 * Permanently delete a ticket (IT only) — for false/test tickets.
 * Cascades child rows; clears nullable FKs and storage objects first.
 */
export async function deleteTicketItAction(
  ticketId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const gate = await requireActiveUserAction();
  if (!gate.ok) return gate;

  if (gate.user.rol !== "uitvoerder") {
    return { ok: false, error: "Alleen uitvoerders mogen tickets verwijderen." };
  }

  try {
    const supabase = await createClient();

    const { data: attachments } = await supabase
      .from("ticket_attachments")
      .select("storage_path")
      .eq("ticket_id", ticketId);
    const paths = (attachments ?? [])
      .map((a) => a.storage_path)
      .filter((p): p is string => Boolean(p));
    if (paths.length > 0) {
      await supabase.storage.from(ATTACHMENTS_BUCKET).remove(paths);
    }

    // Null both FKs: ticket delete cascades comments, and comment_id would block that.
    await supabase
      .from("inbound_messages")
      .update({ ticket_id: null, comment_id: null })
      .eq("ticket_id", ticketId);
    await supabase
      .from("knowledge_articles")
      .update({ related_ticket_id: null })
      .eq("related_ticket_id", ticketId);

    const { error } = await supabase.from("tickets").delete().eq("id", ticketId);
    if (error) {
      return { ok: false, error: error.message };
    }

    revalidatePath("/ranglijst");
    revalidatePath("/werkvoorraad");
    revalidatePath("/spoed");
    revalidatePath("/mijn-tickets");
    revalidatePath("/overzicht");
    revalidatePath("/mijn-werk");
    revalidatePath("/afgerond");
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Verwijderen mislukt.",
    };
  }
}
