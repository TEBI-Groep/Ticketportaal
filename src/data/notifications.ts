import { unstable_noStore as noStore } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { listWatcherUserIds } from "@/data/watchers";
import type {
  AppNotification,
  NotificationKind,
  TicketStatus,
} from "@/lib/types";

/** Fields we pull from the tickets embed for the bell meta line. */
type TicketJoinFields = { ticketnummer: string; onderwerp: string };

/** Supabase may type a many-to-one embed as object or array. */
type TicketJoin =
  | TicketJoinFields
  | TicketJoinFields[]
  | null;

type NotificationRow = {
  id: string;
  ticket_id: string | null;
  kind: string;
  title: string;
  body: string | null;
  payload: Record<string, unknown> | null;
  read_at: string | null;
  created_at: string;
  /** Joined tickets row (or null when ticket_id is unset). */
  tickets?: TicketJoin;
};

/**
 * Normalize a tickets embed to a single object whether Supabase typed it
 * as object or one-element array (Vercel typecheck has bitten us on this).
 */
function ticketFromJoin(
  tickets: TicketJoin | undefined,
): TicketJoinFields | null {
  if (!tickets) return null;
  if (Array.isArray(tickets)) {
    return tickets[0] ?? null;
  }
  return tickets;
}

function mapNotification(row: NotificationRow): AppNotification {
  const payload = (row.payload ?? {}) as AppNotification["payload"];
  // From the tickets join — one select, no per-row lookups.
  const ticket = ticketFromJoin(row.tickets);
  return {
    id: row.id,
    ticketId: row.ticket_id,
    ticketnummer: ticket?.ticketnummer ?? null,
    onderwerp: ticket?.onderwerp ?? null,
    kind: row.kind as NotificationKind,
    title: row.title,
    body: row.body,
    payload: {
      noteId: typeof payload.noteId === "string" ? payload.noteId : undefined,
      commentId:
        typeof payload.commentId === "string" ? payload.commentId : undefined,
      actorId: typeof payload.actorId === "string" ? payload.actorId : undefined,
      actorNaam:
        typeof payload.actorNaam === "string" ? payload.actorNaam : undefined,
      snippet: typeof payload.snippet === "string" ? payload.snippet : undefined,
      // Fuller update text for email; bell keeps using body/snippet.
      mailBody:
        typeof payload.mailBody === "string" ? payload.mailBody : undefined,
      fromStatus:
        typeof payload.fromStatus === "string"
          ? (payload.fromStatus as TicketStatus)
          : undefined,
      toStatus:
        typeof payload.toStatus === "string"
          ? (payload.toStatus as TicketStatus)
          : undefined,
    },
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

/** Unread count for the shell bell badge (own rows only via RLS). */
export async function countUnreadNotifications(): Promise<number> {
  // Inbox is live user state — never serve a cached unread count.
  noStore();
  if (!isSupabaseConfigured()) return 0;
  try {
    const supabase = await createClient();
    const { count, error } = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .is("read_at", null);
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

/** Recent inbox items for the notification dropdown. */
export async function listMyNotifications(
  limit = 20,
): Promise<AppNotification[]> {
  // Match the badge: always read fresh rows when the panel opens.
  noStore();
  if (!isSupabaseConfigured()) return [];
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("notifications")
      .select(
        `
        id,
        ticket_id,
        kind,
        title,
        body,
        payload,
        read_at,
        created_at,
        tickets!notifications_ticket_id_fkey ( ticketnummer, onderwerp )
      `,
      )
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error || !data) return [];
    return data.map((row) => mapNotification(row as NotificationRow));
  } catch {
    return [];
  }
}

/** Truncate note/comment body for in-app bell / inbox preview. */
export function notificationSnippet(tekst: string, max = 80): string {
  const trimmed = tekst.trim().replace(/\s+/g, " ");
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

/**
 * Soft cap for notification emails. Portal comments are already ≤2000 in the
 * UI; this headroom covers full updates without unbounded pastes.
 */
export const NOTIFICATION_MAIL_BODY_MAX = 4000;

/**
 * Fuller text for the email path. Keeps line breaks (unlike the bell snippet)
 * and only truncates above NOTIFICATION_MAIL_BODY_MAX.
 */
export function notificationMailBody(
  tekst: string,
  max = NOTIFICATION_MAIL_BODY_MAX,
): string {
  // Collapse horizontal whitespace; keep newlines for readable mail bodies.
  const trimmed = tekst
    .trim()
    .replace(/[^\S\n]+/g, " ")
    .replace(/\n{3,}/g, "\n\n");
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

export type NotifyPayload = AppNotification["payload"];

/**
 * On privé tickets only Beheerder (uitvoerder) + melder may be notified.
 * Returns null when the ticket is not privé (no extra filter needed).
 */
async function privateNotifyAllowlist(
  ticketId: string,
): Promise<{ melderId: string | null } | null> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("tickets")
      .select("vertrouwelijk, melder_id")
      .eq("id", ticketId)
      .maybeSingle();
    if (error || !data || !data.vertrouwelijk) return null;
    return { melderId: data.melder_id as string | null };
  } catch {
    return null;
  }
}

/** Keep melder + active Beheerders; drop watchers/others who cannot see privé. */
async function filterPrivateNotifyRecipients(
  recipientIds: string[],
  melderId: string | null,
): Promise<string[]> {
  if (recipientIds.length === 0) return [];
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("profiles")
      .select("id, rol")
      .in("id", recipientIds)
      .eq("actief", true);
    if (error || !data) {
      // Fail closed for privé: only melder if present.
      return melderId && recipientIds.includes(melderId) ? [melderId] : [];
    }
    return data
      .filter(
        (row) =>
          row.rol === "uitvoerder" ||
          (melderId !== null && row.id === melderId),
      )
      .map((row) => row.id as string);
  } catch {
    return melderId && recipientIds.includes(melderId) ? [melderId] : [];
  }
}

/**
 * Recipients for ticket events: watchers ∪ melder ∪ eigenaar − actor.
 * Melder is usually already a watcher; eigenaar often is not.
 * Privé tickets are narrowed to Beheerder + melder (RPC enforces the same).
 */
export async function resolveTicketNotifyRecipients(
  ticketId: string,
  actorId: string,
  extras?: { melderId?: string | null; eigenaarId?: string | null },
): Promise<string[]> {
  const watchers = await listWatcherUserIds(ticketId);
  const set = new Set(watchers);
  if (extras?.melderId) set.add(extras.melderId);
  if (extras?.eigenaarId) set.add(extras.eigenaarId);
  set.delete(actorId);

  const prive = await privateNotifyAllowlist(ticketId);
  if (!prive) {
    // Drop inactive recipients in TS too (SQL RPC also filters actief).
    return filterActiveRecipientIds([...set]);
  }

  const melderId = extras?.melderId ?? prive.melderId;
  if (melderId) set.add(melderId);
  set.delete(actorId);
  return filterPrivateNotifyRecipients([...set], melderId);
}

/** Keep only profiles with actief = true. */
async function filterActiveRecipientIds(recipientIds: string[]): Promise<string[]> {
  if (recipientIds.length === 0) return [];
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("profiles")
      .select("id")
      .in("id", recipientIds)
      .eq("actief", true);
    if (error || !data) return [];
    return data.map((row) => row.id as string);
  } catch {
    return [];
  }
}

/**
 * Fan-out via security-definer RPC (works for non-IT commenters too).
 * Also queues email deliveries for Phase A kinds (create / status / comment).
 * Returns how many notification rows were inserted (0 on empty/error).
 */
export async function notifyTicketUsers(input: {
  ticketId: string;
  recipientIds: string[];
  kind: NotificationKind;
  title: string;
  body?: string | null;
  payload?: NotifyPayload;
  /** Include the acting user (ontvangstbevestiging to melder). */
  includeActor?: boolean;
  /** Queue Missive email deliveries (default true for mail-worthy kinds). */
  queueEmail?: boolean;
}): Promise<number> {
  if (!isSupabaseConfigured()) return 0;
  if (input.recipientIds.length === 0) return 0;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("notify_ticket_users", {
      p_ticket_id: input.ticketId,
      p_recipient_ids: input.recipientIds,
      p_kind: input.kind,
      p_title: input.title,
      p_body: input.body ?? null,
      p_payload: input.payload ?? {},
      p_include_actor: Boolean(input.includeActor),
      p_queue_email: input.queueEmail !== false,
    });
    if (error) {
      console.error("notify_ticket_users failed", error.message);
      return 0;
    }
    return typeof data === "number" ? data : 0;
  } catch (err) {
    console.error("notify_ticket_users threw", err);
    return 0;
  }
}
