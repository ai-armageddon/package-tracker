import {
  BULK_FILE_EXTENSIONS,
  MAX_BULK_FILE_SIZE,
  NOTE_TEXTAREA_MAX_HEIGHT,
  NOTE_TEXTAREA_MIN_HEIGHT,
} from "./constants";
import type { BulkImportResponse, BulkProblemRow } from "./types";

export function formatRelativeTime(value: string) {
  const date = new Date(value);
  const diffMs = date.getTime() - Date.now();
  const absMinutes = Math.abs(diffMs) / 60000;
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

  if (absMinutes < 1) return "just now";
  if (absMinutes < 60) return rtf.format(Math.trunc(diffMs / 60000), "minute");
  if (absMinutes / 60 < 24)
    return rtf.format(Math.trunc(diffMs / 3600000), "hour");
  if (absMinutes / 1440 < 30)
    return rtf.format(Math.trunc(diffMs / 86400000), "day");

  return date.toLocaleDateString();
}

export function getFileExtension(fileName: string) {
  const dotIndex = fileName.lastIndexOf(".");
  return dotIndex === -1 ? "" : fileName.slice(dotIndex).toLowerCase();
}

export function dataTransferHasFiles(dataTransfer: DataTransfer | null) {
  return Array.from(dataTransfer?.types || []).includes("Files");
}

export function isEditablePasteTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;

  return Boolean(
    target.closest("input, textarea, select, [contenteditable='true']"),
  );
}

/** Heuristic for the window-level paste handler: does this text look like tracking numbers or an import payload? */
export function looksLikeTrackingPaste(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return false;

  if (
    /^[\[{]/.test(trimmed) &&
    /(tracking|carrier|package|items|data|1z|dt\s*-?\s*\d{4}|(?:\d[\s-]?){12})/i.test(
      trimmed,
    )
  ) {
    return true;
  }

  const upper = trimmed.toUpperCase();
  return [
    /UUS[0-9A-Z\s-]{8,37}/,
    /YWE[0-9A-Z\s-]{8,27}/,
    /1Z[0-9A-Z\s-]{16,24}/,
    /DT[\s-]?\d{12}/,
    /T[\s-]?\d{10}/,
    /MI[0-9A-Z\s-]{7,28}/,
    /(?:\d[\s-]?){12,22}/,
  ].some((pattern) => pattern.test(upper));
}

export function resizeAutoTextarea(element: HTMLTextAreaElement | null) {
  if (!element) return;

  element.style.height = "auto";
  const nextHeight = Math.min(
    Math.max(element.scrollHeight, NOTE_TEXTAREA_MIN_HEIGHT),
    NOTE_TEXTAREA_MAX_HEIGHT,
  );
  element.style.height = `${nextHeight}px`;
  element.style.overflowY =
    element.scrollHeight > NOTE_TEXTAREA_MAX_HEIGHT ? "auto" : "hidden";
}

export function validateBulkFile(file: File) {
  const extension = getFileExtension(file.name);

  if (!BULK_FILE_EXTENSIONS.includes(extension)) {
    return "Use a .txt or .json file.";
  }

  if (file.size === 0) {
    return "File is empty.";
  }

  if (file.size > MAX_BULK_FILE_SIZE) {
    return "File is too large. Keep imports under 1 MB.";
  }

  return null;
}

export function validateBulkFileText(file: File, text: string) {
  const extension = getFileExtension(file.name);

  if (!text.trim()) {
    return "File is empty.";
  }

  if (text.includes("\u0000")) {
    return "File does not look like text.";
  }

  if (extension === ".json") {
    try {
      JSON.parse(text);
    } catch {
      return "JSON file is not valid.";
    }
  }

  return null;
}

export function handleUnauthorized(res: Response) {
  if (res.status !== 401) return false;

  window.location.href = "/login";
  return true;
}

export function getBulkSummary(data: BulkImportResponse) {
  const parts: string[] = [];
  if (data.imported) parts.push(`Imported ${data.imported}`);
  if (data.skipped) parts.push(`Skipped ${data.skipped}`);
  if (data.failed) parts.push(`Needs review ${data.failed}`);
  return parts.join(", ") || "No tracking numbers imported";
}

/** The first few rows worth showing under the import form: skipped/failed rows first, then parse issues. */
export function buildBulkProblemRows(
  bulkResults: BulkImportResponse | null,
): BulkProblemRow[] {
  if (!bulkResults) return [];

  return [
    ...bulkResults.results
      .filter((result) => result.status !== "created")
      .map((result) => ({
        key: `result-${result.row}-${result.trackingNumber}`,
        row: result.row,
        label: result.status === "skipped" ? "Skipped" : "Failed",
        detail: result.error || result.trackingNumber,
      })),
    ...bulkResults.parseIssues.map((issue) => ({
      key: `issue-${issue.row}-${issue.message}`,
      row: issue.row,
      label: "Parse",
      detail: issue.message,
    })),
  ].slice(0, 6);
}

export function countNonEmptyLines(text: string) {
  return text.split(/\r?\n/).filter((line) => line.trim()).length;
}
