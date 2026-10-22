import type { Carrier } from "@/lib/services/carriers";

export interface TrackingItem {
  id: string;
  trackingNumber: string;
  carrier: string;
  title: string | null;
  note: string | null;
  lastStatus: string | null;
  lastStatusDate: string | null;
  lastDetail: string | null;
  lastLocation: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BulkImportIssue {
  row: number;
  message: string;
  raw?: string;
}

export interface BulkImportResult {
  row: number;
  status: "created" | "skipped" | "failed";
  trackingNumber: string;
  carrier: string | null;
  error?: string;
}

export interface BulkImportResponse {
  imported: number;
  skipped: number;
  failed: number;
  parseIssues: BulkImportIssue[];
  results: BulkImportResult[];
}

export interface BulkProblemRow {
  key: string;
  row: number;
  label: string;
  detail: string;
}

export interface TrackingFormState {
  trackingNumber: string;
  carrier: Carrier;
  title: string;
  note: string;
}

export interface EditFormState {
  title: string;
  note: string;
}
