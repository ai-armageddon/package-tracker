"use client";

import type { RefObject } from "react";
import Link from "next/link";
import {
  CarrierBadge,
  getCarrierHref,
  getCarrierTheme,
} from "@/components/carrier-brand";
import { StatusPill } from "@/components/status-pill";
import {
  ACTION_BUTTON_CLASS,
  GHOST_BUTTON_CLASS,
  INPUT_CLASS,
  NOTE_TEXTAREA_MAX_HEIGHT,
  NOTE_TEXTAREA_MIN_HEIGHT,
} from "./constants";
import type { EditFormState, TrackingItem } from "./types";
import { formatRelativeTime, resizeAutoTextarea } from "./utils";

interface TrackingCardProps {
  item: TrackingItem;
  index: number;
  mounted: boolean;
  isChecking: boolean;
  isEditing: boolean;
  editForm: EditFormState;
  editNoteTextareaRef: RefObject<HTMLTextAreaElement | null>;
  onEditFormChange: (form: EditFormState) => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onStartEdit: () => void;
  onCheck: () => void;
  onToggle: () => void;
  onDelete: () => void;
}

export function TrackingCard({
  item,
  index,
  mounted,
  isChecking,
  isEditing,
  editForm,
  editNoteTextareaRef,
  onEditFormChange,
  onSaveEdit,
  onCancelEdit,
  onStartEdit,
  onCheck,
  onToggle,
  onDelete,
}: TrackingCardProps) {
  const itemTheme = getCarrierTheme(item.carrier);
  const itemHref = getCarrierHref(item.carrier, item.trackingNumber);

  return (
    <div
      className={`carrier-card rounded-xl border border-l-2 bg-gray-900/70 p-5 shadow-lg shadow-black/10 hover:border-gray-600 hover:shadow-black/25 ${
        item.active ? "border-gray-700/90" : "border-gray-800 opacity-50"
      } ${isChecking ? "ring-1 ring-emerald-500/30 border-emerald-600/40" : ""} ${itemTheme.cardClass}`}
      style={{
        opacity: mounted ? (item.active ? 1 : 0.5) : 0,
        transform: mounted ? "translateY(0)" : "translateY(12px)",
        transitionDelay: `${index * 60}ms`,
        transitionDuration: "400ms",
        transitionProperty: "opacity, transform, border-color, box-shadow",
        transitionTimingFunction: "ease-out",
      }}
    >
      {isEditing ? (
        <div className="space-y-3 animate-scale-in">
          <label className="block">
            <span className="block text-xs font-medium text-gray-400">
              Title
            </span>
            <input
              type="text"
              value={editForm.title}
              onChange={(e) =>
                onEditFormChange({ ...editForm, title: e.target.value })
              }
              className={INPUT_CLASS}
            />
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-gray-400">
              Note
            </span>
            <textarea
              ref={editNoteTextareaRef}
              value={editForm.note}
              rows={1}
              style={{
                minHeight: NOTE_TEXTAREA_MIN_HEIGHT,
                maxHeight: NOTE_TEXTAREA_MAX_HEIGHT,
              }}
              onChange={(e) => {
                onEditFormChange({
                  ...editForm,
                  note: e.target.value,
                });
                resizeAutoTextarea(e.currentTarget);
              }}
              className={`${INPUT_CLASS} resize-none`}
            />
          </label>
          <div className="flex gap-2">
            <button
              onClick={onSaveEdit}
              className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium transition-all duration-150 hover:bg-blue-500 active:scale-95"
            >
              Save
            </button>
            <button
              onClick={onCancelEdit}
              className={GHOST_BUTTON_CLASS}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-3 flex-wrap">
                <CarrierBadge carrier={item.carrier} />
                <h3 className="font-semibold">
                  <a
                    href={itemHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-blue-400 transition-colors"
                  >
                    {item.title || item.trackingNumber}
                  </a>
                </h3>
                {item.title && (
                  <a
                    href={itemHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-md border border-gray-700/60 bg-gray-800/70 px-1.5 py-0.5 font-mono text-[11px] text-gray-400 transition-colors hover:border-gray-600 hover:text-blue-300"
                  >
                    {item.trackingNumber}
                  </a>
                )}
              </div>
              {item.note && (
                <p className="text-sm text-gray-400 mt-1.5">
                  {item.note}
                </p>
              )}
              {item.lastStatus && (
                <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  <StatusPill status={item.lastStatus} />
                  {item.lastDetail && (
                    <span className="text-[13px] text-gray-500">
                      {item.lastDetail}
                    </span>
                  )}
                </div>
              )}
              {(item.lastLocation || item.lastStatusDate) && (
                <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-xs text-gray-500">
                  {item.lastLocation && (
                    <span>{item.lastLocation}</span>
                  )}
                  {item.lastLocation && item.lastStatusDate && (
                    <span aria-hidden="true" className="text-gray-700">
                      •
                    </span>
                  )}
                  {item.lastStatusDate && (
                    <time
                      dateTime={item.lastStatusDate}
                      title={new Date(
                        item.lastStatusDate,
                      ).toLocaleString()}
                    >
                      {formatRelativeTime(item.lastStatusDate)}
                    </time>
                  )}
                </p>
              )}
              {isChecking && (
                <div className="mt-2.5 inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-300 animate-fade-in">
                  <span className="h-2.5 w-2.5 animate-spin rounded-full border-2 border-emerald-400/30 border-t-emerald-300" />
                  <span className="text-[11px] font-medium">
                    Checking...
                  </span>
                </div>
              )}
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-0.5">
              <Link
                href={`/history/${item.id}`}
                className={ACTION_BUTTON_CLASS}
              >
                History
              </Link>
              <button
                onClick={onStartEdit}
                className={ACTION_BUTTON_CLASS}
              >
                Edit
              </button>
              <button
                onClick={onCheck}
                disabled={isChecking}
                className={`${ACTION_BUTTON_CLASS} ${
                  isChecking
                    ? "text-emerald-400"
                    : "hover:bg-emerald-500/10 hover:text-emerald-300"
                }`}
              >
                {isChecking ? (
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 border-2 border-emerald-400/30 border-t-emerald-300 rounded-full animate-spin" />
                  </span>
                ) : (
                  "Check"
                )}
              </button>
              <button
                onClick={onToggle}
                className={`${ACTION_BUTTON_CLASS} ${
                  item.active
                    ? "hover:bg-amber-500/10 hover:text-amber-300"
                    : "hover:bg-emerald-500/10 hover:text-emerald-300"
                }`}
              >
                {item.active ? "Pause" : "Resume"}
              </button>
              <button
                onClick={onDelete}
                className={`${ACTION_BUTTON_CLASS} hover:bg-red-500/10 hover:text-red-300`}
              >
                Delete
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
