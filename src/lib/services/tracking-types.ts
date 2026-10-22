/** One timeline entry scraped from a carrier tracking page or API. */
export interface TrackingEvent {
  status: string;
  detail: string;
  location: string;
  date: string;
  time: string;
}

/** Normalized tracking result shared by every carrier integration. */
export interface TrackingResult {
  trackingNumber: string;
  summary: string;
  events: TrackingEvent[];
}
