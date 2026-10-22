"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { BulkImportResponse } from "./types";
import {
  dataTransferHasFiles,
  getBulkSummary,
  handleUnauthorized,
  isEditablePasteTarget,
  looksLikeTrackingPaste,
  validateBulkFile,
  validateBulkFileText,
} from "./utils";

interface UseBulkImportOptions {
  /** Called after an import created at least one package. */
  onImported: () => void;
}

/**
 * State and behavior of the bulk import panel: the text/file input, the
 * window-level drag-and-drop and paste shortcuts, and the import request.
 */
export function useBulkImport({ onImported }: UseBulkImportOptions) {
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkInput, setBulkInput] = useState("");
  const [bulkImporting, setBulkImporting] = useState(false);
  const [bulkDragActive, setBulkDragActive] = useState(false);
  const [bulkFileName, setBulkFileName] = useState("");
  const [bulkError, setBulkError] = useState("");
  const [bulkMessage, setBulkMessage] = useState("");
  const [bulkResults, setBulkResults] = useState<BulkImportResponse | null>(
    null,
  );
  const bulkDragDepth = useRef(0);

  const loadBulkText = useCallback((text: string, sourceName: string) => {
    setBulkOpen(true);
    setBulkError("");
    setBulkMessage(`${sourceName} ready`);
    setBulkResults(null);
    setBulkFileName(sourceName);
    setBulkInput(text);
  }, []);

  const loadBulkFile = useCallback(async (file: File | null | undefined) => {
    if (!file) return;

    setBulkOpen(true);
    setBulkError("");
    setBulkMessage("");
    setBulkResults(null);
    setBulkFileName(file.name);

    const fileError = validateBulkFile(file);
    if (fileError) {
      setBulkError(fileError);
      return;
    }

    let text = "";
    try {
      text = await file.text();
    } catch {
      setBulkError("Could not read that file.");
      return;
    }

    const textError = validateBulkFileText(file, text);
    if (textError) {
      setBulkError(textError);
      return;
    }

    loadBulkText(text, file.name);
  }, [loadBulkText]);

  useEffect(() => {
    function handleWindowDragEnter(event: DragEvent) {
      if (!dataTransferHasFiles(event.dataTransfer)) return;

      event.preventDefault();
      bulkDragDepth.current += 1;
      setBulkOpen(true);
      setBulkDragActive(true);
    }

    function handleWindowDragOver(event: DragEvent) {
      if (!dataTransferHasFiles(event.dataTransfer)) return;

      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      setBulkDragActive(true);
    }

    function handleWindowDragLeave(event: DragEvent) {
      if (!dataTransferHasFiles(event.dataTransfer)) return;

      bulkDragDepth.current = Math.max(0, bulkDragDepth.current - 1);
      if (bulkDragDepth.current === 0) setBulkDragActive(false);
    }

    function handleWindowDrop(event: DragEvent) {
      if (!dataTransferHasFiles(event.dataTransfer)) return;

      event.preventDefault();
      bulkDragDepth.current = 0;
      setBulkDragActive(false);

      const files = event.dataTransfer?.files;
      if (!files?.length) return;

      if (files.length > 1) {
        setBulkOpen(true);
        setBulkMessage("");
        setBulkResults(null);
        setBulkError("Drop one .txt or .json file at a time.");
        return;
      }

      void loadBulkFile(files.item(0));
    }

    window.addEventListener("dragenter", handleWindowDragEnter);
    window.addEventListener("dragover", handleWindowDragOver);
    window.addEventListener("dragleave", handleWindowDragLeave);
    window.addEventListener("drop", handleWindowDrop);

    return () => {
      window.removeEventListener("dragenter", handleWindowDragEnter);
      window.removeEventListener("dragover", handleWindowDragOver);
      window.removeEventListener("dragleave", handleWindowDragLeave);
      window.removeEventListener("drop", handleWindowDrop);
    };
  }, [loadBulkFile]);

  useEffect(() => {
    function handleWindowPaste(event: ClipboardEvent) {
      if (isEditablePasteTarget(event.target)) return;

      const text = event.clipboardData?.getData("text/plain") || "";
      if (!looksLikeTrackingPaste(text)) return;

      event.preventDefault();
      loadBulkText(text, "Clipboard paste");
    }

    window.addEventListener("paste", handleWindowPaste);

    return () => {
      window.removeEventListener("paste", handleWindowPaste);
    };
  }, [loadBulkText]);

  async function handleBulkImport(e: FormEvent) {
    e.preventDefault();
    setBulkError("");
    setBulkMessage("");
    setBulkResults(null);

    if (!bulkInput.trim()) {
      setBulkError("Paste tracking numbers or choose a file first.");
      return;
    }

    setBulkImporting(true);
    const res = await fetch("/api/trackings/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: bulkInput }),
    });
    if (handleUnauthorized(res)) {
      setBulkImporting(false);
      return;
    }

    const data = await res.json();

    if (!res.ok) {
      setBulkResults(data.results ? data : null);
      setBulkError(
        data.error || data.parseIssues?.[0]?.message || "Bulk import failed",
      );
    } else {
      setBulkResults(data);
      setBulkMessage(getBulkSummary(data));
      if (data.imported > 0) onImported();
      if (data.imported > 0 && data.skipped === 0 && data.failed === 0) {
        setBulkInput("");
        setBulkFileName("");
      }
    }

    setBulkImporting(false);
  }

  function handleInputChange(value: string) {
    setBulkInput(value);
    setBulkFileName("");
    setBulkError("");
    setBulkMessage("");
    setBulkResults(null);
  }

  function clearBulkInput() {
    setBulkInput("");
    setBulkFileName("");
    setBulkError("");
    setBulkMessage("");
    setBulkResults(null);
  }

  function toggleBulkOpen() {
    setBulkOpen((open) => !open);
  }

  return {
    bulkOpen,
    bulkInput,
    bulkImporting,
    bulkDragActive,
    bulkFileName,
    bulkError,
    bulkMessage,
    bulkResults,
    toggleBulkOpen,
    loadBulkFile,
    handleBulkImport,
    handleInputChange,
    clearBulkInput,
  };
}
