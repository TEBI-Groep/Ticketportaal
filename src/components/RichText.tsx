import { formatRichText } from "@/lib/rich-text";
import styles from "./FormatToolbar.module.css";

/**
 * Safe display of omschrijving with **bold** / *italic*.
 * Newlines kept via pre-wrap; no HTML is injected.
 */
export function RichText({
  text,
  className,
  as: Tag = "p",
}: {
  text: string;
  className?: string;
  as?: "p" | "div" | "span";
}) {
  return (
    <Tag className={`${styles.richBody}${className ? ` ${className}` : ""}`}>
      {formatRichText(text)}
    </Tag>
  );
}
