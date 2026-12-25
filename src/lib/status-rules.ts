import type { Status } from "@/types/library";

export type StatusSnapshot = { status: Status; progress: number; total: number };

export type TransitionPlan =
  | {
      ok: true;
      status: Status;
      progress: number;
      total: number;
      requiresConfirm?: { kind: "complete" | "reset-planned"; message: string };
    }
  | { ok: false; error: string };

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value);
}

/**
 * Applies the shared status and progress rules.
 * - Planned: progress is 0. Resetting saved progress needs confirmation.
 * - In progress: progress is below the total.
 * - Completed: progress is the total. Raising partial progress needs confirmation.
 * - On hold and Dropped: any valid partial progress is kept.
 */
export function planTransition(previous: StatusSnapshot, desired: StatusSnapshot): TransitionPlan {
  const { status, progress, total } = desired;
  if (!isInteger(total) || total < 1) return { ok: false, error: "Total must be a whole number of 1 or more." };
  if (!isInteger(progress) || progress < 0 || progress > total) {
    return { ok: false, error: `Progress must be a whole number from 0 to ${total}.` };
  }

  if (status === "planned") {
    if (progress !== 0) {
      return { ok: false, error: "Planned titles must have 0 progress. Change status to In progress first." };
    }
    if (previous.status !== "planned" && previous.progress > 0) {
      return {
        ok: true, status, progress: 0, total,
        requiresConfirm: { kind: "reset-planned", message: `Set status to Planned and reset progress from ${previous.progress} to 0?` },
      };
    }
    return { ok: true, status, progress: 0, total };
  }

  if (status === "in_progress") {
    if (progress >= total) {
      return { ok: false, error: "Progress is at the total. Set status to Completed instead." };
    }
    return { ok: true, status, progress, total };
  }

  if (status === "completed") {
    if (progress < total) {
      const message = `Mark as Completed and set progress from ${progress} to ${total}?`;
      if (previous.status !== "completed" && previous.progress !== total) {
        return { ok: true, status, progress: total, total, requiresConfirm: { kind: "complete", message } };
      }
      if (previous.status === "completed") {
        return { ok: false, error: "Completed titles must have full progress. Set status to In progress first." };
      }
      return { ok: true, status, progress: total, total };
    }
    return { ok: true, status, progress: total, total };
  }

  // on_hold and dropped keep partial progress.
  return { ok: true, status, progress, total };
}

/** Finds the real status implied by a new progress value. */
export function statusForProgress(entry: StatusSnapshot, progress: number, total: number): Status {
  if (entry.status === "planned" && progress === 0) return "planned";
  if (progress >= total && total > 0) return "completed";
  if (entry.status === "completed" && progress < total) return "in_progress";
  if (entry.status === "planned" && progress > 0) return "in_progress";
  return entry.status;
}

export function completionIsNew(previous: StatusSnapshot, next: StatusSnapshot): boolean {
  return next.status === "completed" && previous.status !== "completed";
}
