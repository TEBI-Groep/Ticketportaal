import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/** One watcher row with display name for IT manage UI. */
export type TicketWatcher = {
  userId: string;
  naam: string;
  /** melder = auto on create; manual = bell or Beheerder add. */
  reason: string;
};

/** True when the user has a manual (or any) watcher row for this ticket. */
export async function isWatchingTicket(
  ticketId: string,
  userId: string,
): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("ticket_watchers")
      .select("ticket_id")
      .eq("ticket_id", ticketId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !data) return false;
    return true;
  } catch {
    return false;
  }
}

/** All user ids watching a ticket (any reason: melder, manual, …). */
export async function listWatcherUserIds(ticketId: string): Promise<string[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("ticket_watchers")
      .select("user_id")
      .eq("ticket_id", ticketId);
    if (error || !data) return [];
    return data.map((row) => row.user_id);
  } catch {
    return [];
  }
}

/**
 * Watchers for a ticket with names (Beheerder manage UI).
 * Sorted by naam; RLS already limits to tickets the viewer can see.
 * Profiles loaded separately — nested embeds have been flaky elsewhere.
 */
export async function listTicketWatchers(
  ticketId: string,
): Promise<TicketWatcher[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("ticket_watchers")
      .select("user_id, reason")
      .eq("ticket_id", ticketId);
    if (error || !data) {
      if (error) console.error("listTicketWatchers", error.message);
      return [];
    }
    if (data.length === 0) return [];

    const userIds = data.map((row) => row.user_id as string);
    const { data: profiles, error: profileError } = await supabase
      .from("profiles")
      .select("id, naam")
      .in("id", userIds);
    if (profileError) {
      console.error("listTicketWatchers profiles", profileError.message);
    }
    const naamById = new Map(
      (profiles ?? []).map((p) => [p.id as string, p.naam as string]),
    );

    const rows: TicketWatcher[] = data.map((row) => ({
      userId: row.user_id as string,
      naam: naamById.get(row.user_id as string) ?? "Onbekend",
      reason: (row.reason as string) ?? "manual",
    }));

    rows.sort((a, b) => a.naam.localeCompare(b.naam, "nl"));
    return rows;
  } catch {
    return [];
  }
}
