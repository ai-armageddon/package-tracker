"use client";

import type { FormEvent } from "react";
import { GHOST_BUTTON_CLASS, PRIMARY_BUTTON_CLASS } from "./constants";
import type { BulkImportResponse } from "./types";
import { buildBulkProblemRows, countNonEmptyLines } from "./utils";

interface BulkImportPanelProps {
  open: boolean;
  input: string;
  fileName: string;
  dragActive: boolean;
  importing: boolean;
  error: string;
  message: string;
  results: BulkImportResponse | null;
  onInputChange: (value: string) => void;
  onFileSelected: (file: File | null | undefined) => void | Promise<void>;
  onClear: () => void;
  onSubmit: (event: FormEvent) => void;
}

export function BulkImportPanel({
  open,
  input,
  fileName,
  dragActive,
  importing,
  error,
  message,
  results,
  onInputChange,
  onFileSelected,
  onClear,
  onSubmit,
}: BulkImportPanelProps) {
  if (!open) return null;

  const bulkLineCount = countNonEmptyLines(input);
  const bulkProblemRows = buildBulkProblemRows(results);

  return (
    <div
      id="bulk-import-menu"
      className="mt-5 rounded-xl border border-gray-800 bg-gray-950/60 p-4 animate-fade-in"
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div
          className={`rounded-lg border border-dashed p-3.5 transition-colors ${
            dragActive
              ? "border-blue-400/70 bg-blue-500/10"
              : "border-gray-700/80 bg-gray-900/60"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-gray-200">
                {fileName || "TXT / JSON"}
              </p>
              <p className="text-xs text-gray-500">
                {bulkLineCount > 0
                  ? `${bulkLineCount} lines loaded`
                  : "Drop file here"}
              </p>
            </div>
            <label
              htmlFor="bulk-import-file"
              className={`${GHOST_BUTTON_CLASS} cursor-pointer`}
            >
              Choose
            </label>
            <input
              id="bulk-import-file"
              type="file"
              accept=".json,.txt,application/json,text/plain"
              className="sr-only"
              onChange={(e) => {
                void onFileSelected(e.target.files?.item(0));
                e.currentTarget.value = "";
              }}
            />
          </div>
        </div>

        <textarea
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          rows={5}
          aria-label="Bulk tracking import"
          placeholder={`Paste tracking numbers or JSON\n1Z999AA10123456784\n9400100000000000000000`}
          className="min-h-36 w-full resize-y rounded-lg border border-gray-800 bg-gray-900/80 px-3 py-3 font-mono text-sm text-gray-100 transition-all duration-200 placeholder:text-gray-600 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={importing}
            className={PRIMARY_BUTTON_CLASS}
          >
            {importing ? (
              <span className="inline-flex items-center gap-2">
                <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Importing...
              </span>
            ) : (
              "Import"
            )}
          </button>
          {input && (
            <button
              type="button"
              onClick={onClear}
              className={GHOST_BUTTON_CLASS}
            >
              Clear
            </button>
          )}
        </div>

        {error && (
          <p className="text-red-400 text-sm animate-fade-in">
            {error}
          </p>
        )}
        {message && (
          <p className="text-green-400 text-sm animate-fade-in">
            {message}
          </p>
        )}
        {bulkProblemRows.length > 0 && (
          <div className="rounded border border-gray-800 bg-gray-950/45 p-3 text-sm text-gray-400 animate-fade-in">
            <div className="space-y-1.5">
              {bulkProblemRows.map((row) => (
                <p key={row.key} className="flex gap-2">
                  <span className="shrink-0 text-gray-500">
                    Row {row.row}
                  </span>
                  <span className="shrink-0 text-gray-300">
                    {row.label}
                  </span>
                  <span className="min-w-0 break-words">
                    {row.detail}
                  </span>
                </p>
              ))}
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
