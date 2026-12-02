"use server";

import { revalidatePath } from "next/cache";
import {
  requireActiveUserAction,
  requireUitvoerderAction,
} from "@/data/auth";
import { getTicketById } from "@/data/tickets";
import {
  listTicketWatchers,
  type TicketWatcher,
} from "@/data/watchers";
import { createClient } from "@/lib/supabase/server";

/** Subscribe the signed-in user to ticket updates (mailing later). */
export async function subscribeToTicketAction(
  ticketId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const gate = await requireActiveUserAction();
  if (!gate.ok) return gate;
  const user = gate.user;

  try {
    const supabase = await createClient();

    const { data: existing } = await supabase
      .from("ticket_watchers")
      .select("ticket_id")
      .eq("ticket_id", ticketId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!existing) {
      const { error } = await supabase.from("ticket_watchers").insert({
        ticket_id: ticketId,
        user_id: user.id,
        reason: "manual",
      });
      if (error) {
        return { ok: false, error: error.message };
      }
    }

    revalidatePath(`/ticket/${ticketId}`);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Abonneren mislukt.",
    };
  }
}

/** Unsubscribe the signed-in user from ticket updates. */
export async function unsubscribeFromTicketAction(
  ticketId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const gate = await requireActiveUserAction();
  if (!gate.ok) return gate;
  const user = gate.user;

  try {
    const supabase = await createClient();

    const { error } = await supabase
      .from("ticket_watchers")
      .delete()
      .eq("ticket_id", ticketId)
      .eq("user_id", user.id);

    if (error) {
      return { ok: false, error: error.message };
    }

    revalidatePath(`/ticket/${ticketId}`);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Afmelden mislukt.",
    };
  }
}

/**
 * Beheerder adds another (or self) user as watcher.
 * RLS: ticket_watchers_insert_uitvoerder + insert_own.
 */
export async function addWatcherAction(
  ticketId: string,
  userId: string,
): Promise<
  { ok: true; watchers: TicketWatcher[] } | { ok: false; error: string }
> {
  const gate = await requireUitvoerderAction();
  if (!gate.ok) return gate;

  if (!ticketId || !userId) {
    return { ok: false, error: "Ticket of gebruiker ontbreekt." };
  }

  try {
    // Ticket must be visible to this Beheerder (can_view_ticket via get).
    const ticket = await getTicketById(ticketId);
    if (!ticket) {
      return { ok: false, error: "Ticket niet gevonden." };
    }

    const supabase = await createClient();

    // Target must exist and be active (inactive accounts shouldn't get updates).
    const { data: target } = await supabase
      .from("profiles")
      .select("id, actief")
      .eq("id", userId)
      .maybeSingle();
    if (!target?.id) {
      return { ok: false, error: "Gebruiker niet gevonden." };
    }
    if (!target.actief) {
      return { ok: false, error: "Deze gebruiker is inactief." };
    }

    const { data: existing } = await supabase
      .from("ticket_watchers")
      .select("ticket_id")
      .eq("ticket_id", ticketId)
      .eq("user_id", userId)
      .maybeSingle();

    if (!existing) {
      const { error } = await supabase.from("ticket_watchers").insert({
        ticket_id: ticketId,
        user_id: userId,
        reason: "manual",
      });
      if (error) {
        return { ok: false, error: error.message };
      }
    }

    const watchers = await listTicketWatchers(ticketId);
    revalidatePath(`/ticket/${ticketId}`);
    return { ok: true, watchers };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Volger toevoegen mislukt.",
    };
  }
}

/**
 * Beheerder removes a watcher (self or other).
 * RLS already allows uitvoerder delete of any row.
 */
export async function removeWatcherAction(
  ticketId: string,
  userId: string,
): Promise<
  { ok: true; watchers: TicketWatcher[] } | { ok: false; error: string }
> {
  const gate = await requireUitvoerderAction();
  if (!gate.ok) return gate;

  if (!ticketId || !userId) {
    return { ok: false, error: "Ticket of gebruiker ontbreekt." };
  }

  try {
    const ticket = await getTicketById(ticketId);
    if (!ticket) {
      return { ok: false, error: "Ticket niet gevonden." };
    }

    const supabase = await createClient();
    const { error } = await supabase
      .from("ticket_watchers")
      .delete()
      .eq("ticket_id", ticketId)
      .eq("user_id", userId);

    if (error) {
      return { ok: false, error: error.message };
    }

    const watchers = await listTicketWatchers(ticketId);
    revalidatePath(`/ticket/${ticketId}`);
    return { ok: true, watchers };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Volger verwijderen mislukt.",
    };
  }
}
