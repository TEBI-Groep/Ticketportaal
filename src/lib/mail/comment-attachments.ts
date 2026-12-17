import { ATTACHMENTS_BUCKET, MAX_ATTACHMENT_BYTES } from "@/lib/attachment-rules";
import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = NonNullable<ReturnType<typeof createAdminClient>>;

/** Missive Drafts API: max 25 attachments; total JSON request must stay under 10 MB. */
export const MISSIVE_MAX_ATTACHMENTS = 25;
export const MISSIVE_MAX_JSON_BYTES = 10 * 1024 * 1024;
/** Leave room for JSON keys, addresses, and the bijlagen list in the HTML body. */
const JSON_HEADROOM_BYTES = 128 * 1024;

/** Signed download links in mail last 7 days (portal UI still uses 1 hour). */
export const MAIL_DOWNLOAD_URL_SECONDS = 7 * 24 * 60 * 60;

export type MissiveMailAttachment = {
  base64_data: string;
  filename: string;
};

export type MailBijlageLink = {
  fileName: string;
  /** True when the file is sent as a real Missive MIME attachment. */
  attached: boolean;
  downloadUrl: string | null;
};

export type PackedCommentMailFiles = {
  missiveAttachments: MissiveMailAttachment[];
  bijlagen: MailBijlageLink[];
};

type CommentAttachmentRow = {
  file_name: string;
  storage_path: string;
  byte_size: number | null;
};

type LoadedCommentFile = {
  fileName: string;
  bytes: Buffer | null;
  downloadUrl: string | null;
};

/**
 * Load Updates & vragen bijlagen for one comment (service role).
 * Downloads Storage objects so they can be attached to the outbound mail.
 */
export async function loadCommentFilesForMail(
  admin: AdminClient,
  ticketId: string,
  commentId: string,
): Promise<LoadedCommentFile[]> {
  const { data, error } = await admin
    .from("ticket_attachments")
    .select("file_name, storage_path, byte_size")
    .eq("ticket_id", ticketId)
    .eq("comment_id", commentId)
    .order("created_at", { ascending: true });

  if (error || !data || data.length === 0) {
    return [];
  }

  const files: LoadedCommentFile[] = [];
  for (const row of data as CommentAttachmentRow[]) {
    const fileName = row.file_name?.trim() || "bestand";
    const downloadUrl = await signedDownloadUrl(admin, row.storage_path);
    const bytes = await downloadAttachmentBytes(
      admin,
      row.storage_path,
      row.byte_size,
    );
    files.push({ fileName, bytes, downloadUrl });
  }
  return files;
}

/**
 * Fit as many files as possible into Missive's 10 MB JSON payload as real
 * attachments. Anything that does not fit becomes a download link in the body.
 */
export function packCommentFilesForMail(
  files: LoadedCommentFile[],
  htmlWithoutBijlagen: string,
): PackedCommentMailFiles {
  const missiveAttachments: MissiveMailAttachment[] = [];
  const bijlagen: MailBijlageLink[] = [];

  // Approximate the JSON envelope around the HTML body (subject, addresses, …).
  let usedBytes =
    Buffer.byteLength(htmlWithoutBijlagen, "utf8") + JSON_HEADROOM_BYTES;

  for (const file of files) {
    const canAttach =
      file.bytes !== null &&
      missiveAttachments.length < MISSIVE_MAX_ATTACHMENTS &&
      usedBytes + estimateAttachmentJsonBytes(file.fileName, file.bytes.length) <=
        MISSIVE_MAX_JSON_BYTES;

    if (canAttach && file.bytes) {
      const base64_data = file.bytes.toString("base64");
      usedBytes += estimateAttachmentJsonBytes(file.fileName, file.bytes.length);
      missiveAttachments.push({ base64_data, filename: file.fileName });
      bijlagen.push({
        fileName: file.fileName,
        attached: true,
        downloadUrl: file.downloadUrl,
      });
      continue;
    }

    bijlagen.push({
      fileName: file.fileName,
      attached: false,
      downloadUrl: file.downloadUrl,
    });
  }

  return { missiveAttachments, bijlagen };
}

/** Force every file to a body link (retry path when Missive rejects the payload). */
export function packCommentFilesAsLinksOnly(
  files: LoadedCommentFile[],
): PackedCommentMailFiles {
  return {
    missiveAttachments: [],
    bijlagen: files.map((file) => ({
      fileName: file.fileName,
      attached: false,
      downloadUrl: file.downloadUrl,
    })),
  };
}

/** JSON size of one Missive attachment object, including surrounding comma/brackets. */
function estimateAttachmentJsonBytes(filename: string, rawBytes: number): number {
  const base64Len = Math.ceil(rawBytes / 3) * 4;
  // {"base64_data":"...","filename":"..."} plus comma
  return base64Len + Buffer.byteLength(filename, "utf8") + 48;
}

async function signedDownloadUrl(
  admin: AdminClient,
  storagePath: string,
): Promise<string | null> {
  const { data } = await admin.storage
    .from(ATTACHMENTS_BUCKET)
    .createSignedUrl(storagePath, MAIL_DOWNLOAD_URL_SECONDS);
  return data?.signedUrl ?? null;
}

async function downloadAttachmentBytes(
  admin: AdminClient,
  storagePath: string,
  byteSize: number | null,
): Promise<Buffer | null> {
  // Skip download when the stored size already exceeds what Missive can carry.
  if (byteSize !== null && byteSize > MAX_ATTACHMENT_BYTES) {
    return null;
  }
  try {
    const { data, error } = await admin.storage
      .from(ATTACHMENTS_BUCKET)
      .download(storagePath);
    if (error || !data) {
      console.error("mail attachment download failed", error?.message);
      return null;
    }
    return Buffer.from(await data.arrayBuffer());
  } catch (err) {
    console.error("mail attachment download threw", err);
    return null;
  }
}
