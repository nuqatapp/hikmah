// One helper used by the ready-made parts in components/ui.
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

// Joins style names, and lets the later one win when two disagree.
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
