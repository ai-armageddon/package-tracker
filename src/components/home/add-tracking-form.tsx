"use client";

import type { FormEvent, RefObject } from "react";
import { CARRIERS, type Carrier } from "@/lib/services/carriers";
import { CarrierLogo, getCarrierTheme } from "@/components/carrier-brand";
import {
  INPUT_CLASS,
  NOTE_TEXTAREA_MAX_HEIGHT,
  NOTE_TEXTAREA_MIN_HEIGHT,
  PRIMARY_BUTTON_CLASS,
} from "./constants";
import type { TrackingFormState } from "./types";
import { resizeAutoTextarea } from "./utils";

interface AddTrackingFormProps {
  form: TrackingFormState;
  detectedCarrier: Carrier | null;
  adding: boolean;
  error: string;
  noteTextareaRef: RefObject<HTMLTextAreaElement | null>;
  onTrackingNumberChange: (value: string) => void;
  onFormChange: (form: TrackingFormState) => void;
  onSubmit: (event: FormEvent) => void;
}

export function AddTrackingForm({
  form,
  detectedCarrier,
  adding,
  error,
  noteTextareaRef,
  onTrackingNumberChange,
  onFormChange,
  onSubmit,
}: AddTrackingFormProps) {
  const formCarrierTheme = getCarrierTheme(form.carrier);

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <label className="block sm:col-span-2">
          <span className="block text-xs font-medium text-gray-400">
            Tracking number *
          </span>
          <input
            type="text"
            value={form.trackingNumber}
            onChange={(e) => onTrackingNumberChange(e.target.value)}
            placeholder="1Z999AA10123456784"
            className={`${INPUT_CLASS} font-mono placeholder:font-sans`}
          />
        </label>
        <label className="block sm:col-span-2">
          <span className="block text-xs font-medium text-gray-400">
            Title (optional)
          </span>
          <input
            type="text"
            value={form.title}
            onChange={(e) => onFormChange({ ...form, title: e.target.value })}
            placeholder="e.g. Birthday gift"
            className={INPUT_CLASS}
          />
        </label>
        <label className="block sm:col-span-4">
          <span className="block text-xs font-medium text-gray-400">
            Note (optional)
          </span>
          <textarea
            ref={noteTextareaRef}
            value={form.note}
            rows={1}
            style={{
              minHeight: NOTE_TEXTAREA_MIN_HEIGHT,
              maxHeight: NOTE_TEXTAREA_MAX_HEIGHT,
            }}
            onChange={(e) => {
              onFormChange({ ...form, note: e.target.value });
              resizeAutoTextarea(e.currentTarget);
            }}
            placeholder="Anything worth remembering about this package…"
            className={`${INPUT_CLASS} resize-none`}
          />
        </label>
        <div className="sm:col-span-4">
          {form.trackingNumber && (
            <div className="flex items-center gap-3 animate-fade-in flex-wrap">
              <span className="text-sm text-gray-400">Carrier:</span>
              <div className="inline-flex items-center gap-2 rounded-md border border-gray-700/80 bg-gray-800/70 pl-2 transition-all duration-200 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20">
                <CarrierLogo
                  carrier={form.carrier}
                  className="carrier-logo-select"
                />
                <select
                  value={form.carrier}
                  onChange={(e) =>
                    onFormChange({ ...form, carrier: e.target.value as Carrier })
                  }
                  className="bg-transparent py-2 pl-1 pr-3 text-sm focus:outline-none"
                >
                  {CARRIERS.map((carrier) => (
                    <option key={carrier} value={carrier}>
                      {carrier}
                    </option>
                  ))}
                </select>
              </div>
              {detectedCarrier && (
                <span
                  aria-live="polite"
                  className={`inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider whitespace-nowrap ${getCarrierTheme(detectedCarrier).detectedClass}`}
                >
                  <CarrierLogo
                    carrier={detectedCarrier}
                    className="carrier-badge-logo"
                  />
                  {detectedCarrier === form.carrier
                    ? `Auto-detected ${detectedCarrier}`
                    : `Detected ${detectedCarrier}`}
                </span>
              )}
              <span className="text-xs text-gray-500 leading-snug">
                {formCarrierTheme.formatHint}
              </span>
            </div>
          )}
        </div>
      </div>
      {error && (
        <p className="text-red-400 text-sm animate-fade-in">{error}</p>
      )}
      <button
        type="submit"
        disabled={adding}
        className={PRIMARY_BUTTON_CLASS}
      >
        {adding ? (
          <span className="inline-flex items-center gap-2">
            <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            Adding...
          </span>
        ) : (
          "Add Tracking"
        )}
      </button>
    </form>
  );
}
