"use client";

import type { RefObject } from "react";
import { wrapTextareaSelection } from "@/lib/rich-text";
import styles from "./FormatToolbar.module.css";

type FormatToolbarProps = {
  /** Controlled textarea value. */
  value: string;
  onChange: (next: string) => void;
  /** Ref to the textarea so we can read/restore selection. */
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  /** Compact hint under the buttons. */
  showHint?: boolean;
};

/**
 * Minimal bold/italic toolbar for omschrijving textareas.
 * Writes markdown markers (** / *) — rendering happens via formatRichText.
 */
export function FormatToolbar({
  value,
  onChange,
  textareaRef,
  showHint = true,
}: FormatToolbarProps) {
  function apply(marker: "**" | "*") {
    const el = textareaRef.current;
    if (!el) return;
    const { next, selectionStart, selectionEnd } = wrapTextareaSelection(
      el,
      value,
      marker,
    );
    onChange(next);
    // Restore focus + selection around the wrapped word after React updates value.
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(selectionStart, selectionEnd);
    });
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.buttons} role="toolbar" aria-label="Tekstopmaak">
        <button
          type="button"
          className={styles.btn}
          aria-label="Vet"
          title="Vet (**tekst**)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => apply("**")}
        >
          <strong>B</strong>
        </button>
        <button
          type="button"
          className={styles.btn}
          aria-label="Cursief"
          title="Cursief (*tekst*)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => apply("*")}
        >
          <em>I</em>
        </button>
      </div>
      {showHint ? (
        <p className={styles.hint}>
          Vet: **tekst** · Cursief: *tekst*
        </p>
      ) : null}
    </div>
  );
}
