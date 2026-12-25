import { describe, expect, it } from "vitest";
import { completionIsNew, planTransition, statusForProgress } from "@/lib/status-rules";

describe("status and progress rules", () => {
  it("asks to confirm marking a partial title as completed", () => {
    const plan = planTransition(
      { status: "in_progress", progress: 4, total: 12 },
      { status: "completed", progress: 4, total: 12 },
    );
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.progress).toBe(12);
      expect(plan.requiresConfirm?.kind).toBe("complete");
      expect(plan.requiresConfirm?.message).toContain("12");
    }
  });

  it("does not ask again when progress is already full", () => {
    const plan = planTransition(
      { status: "in_progress", progress: 12, total: 12 },
      { status: "completed", progress: 12, total: 12 },
    );
    expect(plan.ok && !plan.requiresConfirm).toBe(true);
  });

  it("rejects lowering progress while the status is still Completed", () => {
    const plan = planTransition(
      { status: "completed", progress: 12, total: 12 },
      { status: "completed", progress: 6, total: 12 },
    );
    expect(plan.ok).toBe(false);
  });

  it("asks to confirm resetting progress when moving to Planned", () => {
    const plan = planTransition(
      { status: "in_progress", progress: 5, total: 12 },
      { status: "planned", progress: 0, total: 12 },
    );
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.progress).toBe(0);
      expect(plan.requiresConfirm?.kind).toBe("reset-planned");
      expect(plan.requiresConfirm?.message).toContain("5");
    }
  });

  it("keeps Planned at zero progress", () => {
    expect(planTransition({ status: "planned", progress: 0, total: 12 }, { status: "planned", progress: 0, total: 12 }).ok).toBe(true);
    expect(planTransition({ status: "planned", progress: 0, total: 12 }, { status: "planned", progress: 3, total: 12 }).ok).toBe(false);
    expect(planTransition({ status: "planned", progress: 0, total: 12 }, { status: "in_progress", progress: 1, total: 12 }).ok).toBe(true);
  });

  it("does not permit In progress at the total", () => {
    expect(planTransition({ status: "in_progress", progress: 2, total: 12 }, { status: "in_progress", progress: 12, total: 12 }).ok).toBe(false);
    expect(planTransition({ status: "in_progress", progress: 2, total: 12 }, { status: "in_progress", progress: 11, total: 12 }).ok).toBe(true);
  });

  it("keeps partial progress on hold and dropped", () => {
    expect(planTransition({ status: "in_progress", progress: 5, total: 12 }, { status: "on_hold", progress: 5, total: 12 })).toMatchObject({ ok: true, status: "on_hold", progress: 5 });
    expect(planTransition({ status: "in_progress", progress: 5, total: 12 }, { status: "dropped", progress: 5, total: 12 })).toMatchObject({ ok: true, status: "dropped", progress: 5 });
  });

  it("rejects out of range values", () => {
    expect(planTransition({ status: "in_progress", progress: 0, total: 10 }, { status: "in_progress", progress: 0, total: 0 }).ok).toBe(false);
    expect(planTransition({ status: "in_progress", progress: 0, total: 10 }, { status: "in_progress", progress: 11, total: 10 }).ok).toBe(false);
    expect(planTransition({ status: "in_progress", progress: 0, total: 10 }, { status: "in_progress", progress: 1.5, total: 10 }).ok).toBe(false);
  });

  it("derives a status from a progress update", () => {
    expect(statusForProgress({ status: "in_progress", progress: 2, total: 10 }, 10, 10)).toBe("completed");
    expect(statusForProgress({ status: "planned", progress: 0, total: 10 }, 0, 10)).toBe("planned");
    expect(statusForProgress({ status: "planned", progress: 0, total: 10 }, 2, 10)).toBe("in_progress");
    expect(statusForProgress({ status: "completed", progress: 10, total: 10 }, 4, 10)).toBe("in_progress");
    expect(statusForProgress({ status: "on_hold", progress: 4, total: 10 }, 5, 10)).toBe("on_hold");
  });

  it("detects new completion events only once", () => {
    expect(completionIsNew({ status: "in_progress", progress: 4, total: 10 }, { status: "completed", progress: 4, total: 10 })).toBe(true);
    expect(completionIsNew({ status: "completed", progress: 10, total: 10 }, { status: "completed", progress: 10, total: 10 })).toBe(false);
  });
});
