"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type { FormEvent } from "react";
import {
  detectCarrierFromPartialInput,
  type Carrier,
} from "@/lib/services/carriers";
import { AddTrackingForm } from "@/components/home/add-tracking-form";
import { BulkImportPanel } from "@/components/home/bulk-import-panel";
import { DropOverlay } from "@/components/home/drop-overlay";
import { TrackingCard } from "@/components/home/tracking-card";
import {
  EmptyTrackingState,
  TrackedPackagesHeader,
  TrackingListSkeleton,
} from "@/components/home/tracking-list";
import { useBulkImport } from "@/components/home/use-bulk-import";
import { DEFAULT_CARRIER, GHOST_BUTTON_CLASS } from "@/components/home/constants";
import type {
  EditFormState,
  TrackingFormState,
  TrackingItem,
} from "@/components/home/types";
import { handleUnauthorized, resizeAutoTextarea } from "@/components/home/utils";

export default function HomePage() {
  const [items, setItems] = useState<TrackingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<TrackingFormState>({
    trackingNumber: "",
    carrier: DEFAULT_CARRIER,
    title: "",
    note: "",
  });
  const [detectedCarrier, setDetectedCarrier] = useState<Carrier | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [checkingIds, setCheckingIds] = useState<Set<string>>(new Set());
  const [editId, setEditId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<EditFormState>({ title: "", note: "" });
  const [mounted, setMounted] = useState(false);
  const noteTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editNoteTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const fetchItems = useCallback(async () => {
    const res = await fetch("/api/trackings");
    if (handleUnauthorized(res)) return;

    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to load tracking numbers");
      setItems([]);
      setLoading(false);
      return;
    }

    setItems(data);
    setLoading(false);
  }, []);

  const bulk = useBulkImport({ onImported: fetchItems });

  useEffect(() => {
    fetchItems();
    setTimeout(() => setMounted(true), 50);
  }, [fetchItems]);

  useEffect(() => {
    resizeAutoTextarea(noteTextareaRef.current);
  }, [form.note]);

  useEffect(() => {
    if (editId) resizeAutoTextarea(editNoteTextareaRef.current);
  }, [editId, editForm.note]);

  function handleTrackingChange(value: string) {
    const detected = detectCarrierFromPartialInput(value);
    setDetectedCarrier(detected);
    setForm((prev) => ({
      ...prev,
      trackingNumber: value,
      carrier: detected || prev.carrier,
    }));
  }

  function upsertItem(item: TrackingItem) {
    setItems((prev) => {
      const existingIndex = prev.findIndex((current) => current.id === item.id);
      if (existingIndex === -1) return [item, ...prev];

      const next = [...prev];
      next[existingIndex] = item;
      return next;
    });
  }

  async function runItemCheck(id: string, minVisibleMs = 1000) {
    const startedAt = Date.now();
    setCheckingIds((prev) => new Set(prev).add(id));

    try {
      const res = await fetch(`/api/trackings/${id}/check`, { method: "POST" });
      if (handleUnauthorized(res)) return;

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to check tracking number");
        return;
      }

      if (data?.id) {
        upsertItem(data);
      } else {
        fetchItems();
      }
    } finally {
      const remainingMs = Math.max(0, minVisibleMs - (Date.now() - startedAt));
      setTimeout(() => {
        setCheckingIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }, remainingMs);
    }
  }

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!form.trackingNumber.trim()) return;

    setAdding(true);
    const res = await fetch("/api/trackings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    if (handleUnauthorized(res)) {
      setAdding(false);
      return;
    }

    const data = await res.json();

    if (!res.ok) {
      setError(data.error || "Failed to add");
    } else {
      upsertItem(data);
      setForm({
        trackingNumber: "",
        carrier: DEFAULT_CARRIER,
        title: "",
        note: "",
      });
      setDetectedCarrier(null);
      void runItemCheck(data.id);
    }
    setAdding(false);
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/trackings/${id}`, { method: "DELETE" });
    if (handleUnauthorized(res)) return;

    fetchItems();
  }

  async function handleToggle(item: TrackingItem) {
    const res = await fetch(`/api/trackings/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: !item.active }),
    });
    if (handleUnauthorized(res)) return;

    fetchItems();
  }

  function startEdit(item: TrackingItem) {
    setEditId(item.id);
    setEditForm({ title: item.title || "", note: item.note || "" });
  }

  async function handleSaveEdit() {
    if (!editId) return;
    const res = await fetch(`/api/trackings/${editId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(editForm),
    });
    if (handleUnauthorized(res)) return;

    setEditId(null);
    fetchItems();
  }

  async function handleCheck() {
    setChecking(true);
    const activeIds = new Set(items.filter((i) => i.active).map((i) => i.id));
    setCheckingIds(activeIds);
    const res = await fetch("/api/check", { method: "POST" });
    if (handleUnauthorized(res)) return;

    setTimeout(() => {
      setChecking(false);
      setCheckingIds(new Set());
      fetchItems();
    }, 2000);
  }

  async function handleCheckItem(id: string) {
    await runItemCheck(id);
  }

  return (
    <>
      <DropOverlay active={bulk.bulkDragActive} />
      <div className="space-y-8">
      <div
        className={`rounded-xl border border-gray-800 bg-gray-900/70 p-6 shadow-xl shadow-black/20 transition-all duration-500 ${mounted ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4"}`}
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Add Tracking Number</h2>
            <p className="mt-0.5 text-xs text-gray-500">
              Paste a number — the carrier is detected automatically.
            </p>
          </div>
          <button
            type="button"
            aria-controls="bulk-import-menu"
            aria-expanded={bulk.bulkOpen}
            onClick={bulk.toggleBulkOpen}
            className={`${GHOST_BUTTON_CLASS} shrink-0`}
          >
            {bulk.bulkOpen ? "Close Import" : "Bulk Import"}
          </button>
        </div>
        <AddTrackingForm
          form={form}
          detectedCarrier={detectedCarrier}
          adding={adding}
          error={error}
          noteTextareaRef={noteTextareaRef}
          onTrackingNumberChange={handleTrackingChange}
          onFormChange={setForm}
          onSubmit={handleAdd}
        />

        <BulkImportPanel
          open={bulk.bulkOpen}
          input={bulk.bulkInput}
          fileName={bulk.bulkFileName}
          dragActive={bulk.bulkDragActive}
          importing={bulk.bulkImporting}
          error={bulk.bulkError}
          message={bulk.bulkMessage}
          results={bulk.bulkResults}
          onInputChange={bulk.handleInputChange}
          onFileSelected={bulk.loadBulkFile}
          onClear={bulk.clearBulkInput}
          onSubmit={bulk.handleBulkImport}
        />
      </div>

      <TrackedPackagesHeader
        count={items.length}
        checking={checking}
        onCheckAll={handleCheck}
      />

      {loading ? (
        <TrackingListSkeleton />
      ) : items.length === 0 ? (
        <EmptyTrackingState />
      ) : (
        <div className="space-y-3">
          {items.map((item, i) => (
            <TrackingCard
              key={item.id}
              item={item}
              index={i}
              mounted={mounted}
              isChecking={checkingIds.has(item.id)}
              isEditing={editId === item.id}
              editForm={editForm}
              editNoteTextareaRef={editNoteTextareaRef}
              onEditFormChange={setEditForm}
              onSaveEdit={handleSaveEdit}
              onCancelEdit={() => setEditId(null)}
              onStartEdit={() => startEdit(item)}
              onCheck={() => handleCheckItem(item.id)}
              onToggle={() => handleToggle(item)}
              onDelete={() => handleDelete(item.id)}
            />
          ))}
        </div>
      )}
      </div>
    </>
  );
}
