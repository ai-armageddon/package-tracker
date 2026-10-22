import type { Carrier } from "@/lib/services/carriers";

export const DEFAULT_CARRIER: Carrier = "USPS";
export const MAX_BULK_FILE_SIZE = 1024 * 1024;
export const BULK_FILE_EXTENSIONS = [".json", ".txt"];
export const NOTE_TEXTAREA_MIN_HEIGHT = 42;
export const NOTE_TEXTAREA_MAX_HEIGHT = 160;

export const INPUT_CLASS =
  "mt-1.5 w-full rounded-md border border-gray-700/80 bg-gray-800/70 px-3 py-2 text-sm transition-all duration-200 placeholder:text-gray-600 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20";
export const PRIMARY_BUTTON_CLASS =
  "rounded-md bg-blue-600 px-4 py-2 text-sm font-medium shadow-lg shadow-blue-950/30 transition-all duration-200 hover:bg-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50";
export const GHOST_BUTTON_CLASS =
  "rounded-md border border-gray-700/80 bg-gray-800/60 px-3 py-1.5 text-xs font-medium text-gray-300 transition-colors hover:border-gray-600 hover:bg-gray-800 hover:text-gray-100";
export const ACTION_BUTTON_CLASS =
  "rounded-md px-2 py-1 text-xs font-medium text-gray-500 transition-colors hover:bg-gray-800 hover:text-gray-200";
