import { dayTotals } from "./aggregate.ts";
import type { DayFile, Profile, Targets } from "./schemas.ts";
import { datesBetween, shiftDate } from "./wake-day.ts";

const KCAL_PER_KG = 7700;
const MAINTENANCE_MIN_SPAN_DAYS = 14;
const MAINTENANCE_MAX_SPAN_DAYS = 28;
const MIN_USABLE_DAYS = 10;
const MIN_WEIGH_INS = 6;
// Early loss on a new diet is mostly water, so it says nothing about
// maintenance yet.
const WATER_WEIGHT_DAYS = 14;
const MIN_MEALS_WHEN_UNMARKED = 3;
const MAX_STEP_KCAL = 150;
const PROTEIN_RESET_KG = 5;
const PROTEIN_G_PER_KG = 1;
const PROTEIN_MIN_G = 100;
const STEPS_MIN_DAYS = 5;
const STEPS_STEP = 500;
const STEPS_CAP = 10_000;
const MIFFLIN_ACTIVITY = 1.3;
const HONESTY_GAP_KCAL = 400;
// The coach rules' "rapid unexplained loss" red flag, in numbers.
const RAPID_LOSS_PCT_PER_WEEK = 1.5;
const RAPID_LOSS_DAYS = 14;
const RAPID_LOSS_MIN_DAYS = 7;

export interface TrendPoint {
  date: string;
  kg: number;
}

// A day counts toward measured maintenance when the owner closed it, or,
// for days from before `complete` existed, when it has at least 3 meals.
// A day closed with nothing logged would read as 0 kcal, so it never counts.
export function isUsableDay(day: DayFile): boolean {
  if (day.complete !== undefined) {
    return day.complete && day.meals.length > 0;
  }
  return day.meals.length >= MIN_MEALS_WHEN_UNMARKED;
}

// The start of the run of targets ending at the active one in which every
// earlier target passes `sameRun`.
function runStart(
  targets: Targets[],
  active: Targets,
  sameRun: (target: Targets) => boolean
): string {
  const earlier = targets
    .filter((t) => t.effectiveFrom < active.effectiveFrom)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  let start = active.effectiveFrom;
  for (const target of earlier) {
    if (!sameRun(target)) {
      break;
    }
    start = target.effectiveFrom;
  }
  return start;
}

// The run of gohan targets ending at the active one is one diet: its weekly
// tweaks do not restart the water-weight clock. A dietitian target does.
export function dietStart(targets: Targets[], active: Targets): string {
  if (active.source === "dietitian") {
    return active.effectiveFrom;
  }
  return runStart(targets, active, (t) => t.source === "gohan");
}

export interface Maintenance {
  avgIntakeKcal: number | null;
  kcal: number | null;
  reason: string | null;
  spanDays: number;
  trendChangeKg: number | null;
  usableDays: number;
  weighIns: number;
  window: { from: string; to: string } | null;
}

export interface MaintenanceInput {
  days: DayFile[];
  // Start of the current diet (see dietStart), or null without a target.
  dietStart: string | null;
  to: string;
  // One point per date, from a weight series that starts well before the
  // window so the EMA is warmed up.
  trend: TrendPoint[];
}

const fmt = (n: number) => n.toLocaleString("en-US");

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

export function measureMaintenance(input: MaintenanceInput): Maintenance {
  const empty = {
    kcal: null,
    avgIntakeKcal: null,
    trendChangeKg: null,
    spanDays: 0,
    usableDays: 0,
    weighIns: 0,
  };
  const earliest = shiftDate(input.to, 1 - MAINTENANCE_MAX_SPAN_DAYS);
  const afterWater =
    input.dietStart === null
      ? earliest
      : shiftDate(input.dietStart, WATER_WEIGHT_DAYS);
  const from = afterWater > earliest ? afterWater : earliest;
  const windowDays = datesBetween(from, input.to).length;
  if (windowDays < MAINTENANCE_MIN_SPAN_DAYS) {
    const ready = shiftDate(afterWater, MAINTENANCE_MIN_SPAN_DAYS - 1);
    return {
      ...empty,
      window: null,
      reason: `The first ${WATER_WEIGHT_DAYS} days of a diet are mostly water weight, so measuring starts ${afterWater} and needs ${MAINTENANCE_MIN_SPAN_DAYS} days of data after that (ready from ${ready}).`,
    };
  }
  const window = { from, to: input.to };
  const inWindow = input.days.filter(
    (d) => d.date >= window.from && d.date <= window.to
  );
  const weighIns = inWindow.filter((d) => d.body?.weightKg !== undefined);
  const first = input.trend.find(
    (p) => p.date >= window.from && p.date <= window.to
  );
  const last = input.trend.findLast(
    (p) => p.date >= window.from && p.date <= window.to
  );
  const spanDays =
    first && last ? datesBetween(first.date, last.date).length - 1 : 0;
  const usable =
    first && last
      ? inWindow.filter(
          (d) => d.date >= first.date && d.date <= last.date && isUsableDay(d)
        )
      : [];
  const facts = {
    window,
    spanDays,
    usableDays: usable.length,
    weighIns: weighIns.length,
  };
  const missing: string[] = [];
  if (weighIns.length < MIN_WEIGH_INS) {
    missing.push(
      `${plural(weighIns.length, "weigh-in")} (need ${MIN_WEIGH_INS})`
    );
  }
  if (usable.length < MIN_USABLE_DAYS) {
    missing.push(
      `${plural(usable.length, "complete day")} between weigh-ins (need ${MIN_USABLE_DAYS})`
    );
  }
  if (!(first && last) || spanDays === 0 || missing.length > 0) {
    return {
      ...empty,
      ...facts,
      reason: `Not enough data from ${window.from} to ${window.to}: ${missing.join(" and ") || "weigh-ins on at least two different days needed"}.`,
    };
  }
  const avgIntake =
    usable.reduce((acc, d) => acc + dayTotals(d).kcal, 0) / usable.length;
  const trendChange = last.kg - first.kg;
  return {
    ...facts,
    kcal: Math.round(avgIntake - (trendChange * KCAL_PER_KG) / spanDays),
    avgIntakeKcal: Math.round(avgIntake),
    trendChangeKg: Math.round(trendChange * 100) / 100,
    reason: null,
  };
}

export interface TargetProposal {
  basis: {
    // step: held to 150 kcal of change; pace: raised so the deficit stays
    // within the top of the pace range; floor: held at the floor.
    capped: "step" | "pace" | "floor" | null;
    deficitKcal: number;
    idealKcal: number;
    maintenanceKcal: number;
    pacePctPerWeek: number;
    trendKg: number;
  } | null;
  reason: string | null;
  // A new gohan target to write, without `reason` (the agent writes that in
  // plain words from `basis`), or null to keep the current one.
  target: Omit<Targets, "reason" | "notes"> | null;
}

export interface ProposalInput {
  // The target active at the end of the reviewed window.
  current: Targets | null;
  // Any dietitian target active at or scheduled before effectiveFrom.
  dietitianActive: boolean;
  effectiveFrom: string;
  maintenance: Maintenance;
  // The step target from proposeSteps, or null to keep the current one.
  proposedSteps: number | null;
  // Trend weight when protein last changed (see proteinStart).
  trendAtProteinStartKg: number | null;
  trendKg: number | null;
}

function roundTo(n: number, step: number): number {
  return Math.round(n / step) * step;
}

// Where the active protein target began: weekly kcal or step tweaks copy
// protein forward, so earlier targets with the same protein count too.
// Measuring from the active target alone would restart the 5 kg count every
// week and protein would never move.
export function proteinStart(targets: Targets[], active: Targets): string {
  return runStart(targets, active, (t) => t.proteinG === active.proteinG);
}

export function proposeProtein(
  current: Targets,
  trendKg: number | null,
  trendAtProteinStartKg: number | null
): number {
  if (
    trendKg === null ||
    trendAtProteinStartKg === null ||
    Math.abs(trendKg - trendAtProteinStartKg) <= PROTEIN_RESET_KG
  ) {
    return current.proteinG;
  }
  return Math.max(PROTEIN_MIN_G, roundTo(trendKg * PROTEIN_G_PER_KG, 5));
}

type KcalBasis = NonNullable<TargetProposal["basis"]>;

function proposeKcal(
  current: Targets,
  pace: [number, number],
  maintenance: number,
  trendKg: number
): { kcal: number; basis: KcalBasis } {
  const dailyDeficit = (pct: number) =>
    (trendKg * (pct / 100) * KCAL_PER_KG) / 7;
  const midPace = (pace[0] + pace[1]) / 2;
  const deficit = Math.round(dailyDeficit(midPace));
  const ideal = roundTo(maintenance - deficit, 10);
  let kcal = Math.min(
    current.kcal + MAX_STEP_KCAL,
    Math.max(current.kcal - MAX_STEP_KCAL, ideal)
  );
  let capped: KcalBasis["capped"] = kcal === ideal ? null : "step";
  // The 150 kcal step never holds the target where the owner would lose
  // faster than the top of the pace range.
  const paceMin = Math.ceil((maintenance - dailyDeficit(pace[1])) / 10) * 10;
  if (kcal < paceMin) {
    kcal = paceMin;
    capped = "pace";
  }
  if (kcal < current.floorKcal) {
    kcal = current.floorKcal;
    capped = "floor";
  }
  return {
    kcal,
    basis: {
      capped,
      deficitKcal: deficit,
      idealKcal: ideal,
      maintenanceKcal: maintenance,
      pacePctPerWeek: midPace,
      trendKg: Math.round(trendKg * 10) / 10,
    },
  };
}

function kcalBlocker(input: ProposalInput, current: Targets): string | null {
  if (input.maintenance.kcal === null) {
    return `Calories stay: no measured maintenance yet. ${input.maintenance.reason ?? ""}`.trim();
  }
  if (input.trendKg === null) {
    return "Calories stay: no recent trend weight.";
  }
  if (current.pacePctPerWeek === undefined) {
    return "Calories stay: the active target has no pace range.";
  }
  return null;
}

export function proposeTarget(input: ProposalInput): TargetProposal {
  const { current } = input;
  if (current === null) {
    return {
      target: null,
      reason: "No target is active, so there is nothing to adjust.",
      basis: null,
    };
  }
  if (input.dietitianActive) {
    return {
      target: null,
      reason: "The dietitian's target is active; gohan does not change it.",
      basis: null,
    };
  }
  const blocker = kcalBlocker(input, current);
  const plan =
    blocker === null &&
    input.maintenance.kcal !== null &&
    input.trendKg !== null &&
    current.pacePctPerWeek !== undefined
      ? proposeKcal(
          current,
          current.pacePctPerWeek,
          input.maintenance.kcal,
          input.trendKg
        )
      : null;
  const kcal = Math.max(plan?.kcal ?? current.kcal, current.floorKcal);
  const basis = plan?.basis ?? null;
  const proteinG = proposeProtein(
    current,
    input.trendKg,
    input.trendAtProteinStartKg
  );
  const stepsTarget = input.proposedSteps ?? current.stepsTarget;
  if (
    kcal === current.kcal &&
    proteinG === current.proteinG &&
    stepsTarget === current.stepsTarget
  ) {
    return {
      target: null,
      reason:
        blocker ??
        `The current target already matches the data (${fmt(current.kcal)} kcal).`,
      basis,
    };
  }
  return {
    target: {
      effectiveFrom: input.effectiveFrom,
      source: "gohan",
      kcal,
      proteinG,
      floorKcal: current.floorKcal,
      ...(current.pacePctPerWeek && {
        pacePctPerWeek: current.pacePctPerWeek,
      }),
      ...(stepsTarget !== undefined && { stepsTarget }),
    },
    reason: blocker,
    basis,
  };
}

export interface StepsProposal {
  avg7d: number | null;
  current: number | null;
  daysWithSteps: number;
  proposed: number | null;
  reason: string;
}

// steps7d holds the last 7 dates' step counts, null where none was logged.
export function proposeSteps(
  current: number | null,
  steps7d: Array<number | null>
): StepsProposal {
  const logged = steps7d.filter((s): s is number => s !== null);
  const avg =
    logged.length === 0
      ? null
      : Math.round(logged.reduce((a, b) => a + b, 0) / logged.length);
  const base = { current, avg7d: avg, daysWithSteps: logged.length };
  if (current === null) {
    return { ...base, proposed: null, reason: "No step target is set." };
  }
  if (logged.length < STEPS_MIN_DAYS) {
    return {
      ...base,
      proposed: null,
      reason: `Steps logged on ${logged.length} of the last 7 days; ${STEPS_MIN_DAYS} needed to judge the step target.`,
    };
  }
  if (avg === null || avg < current) {
    return {
      ...base,
      proposed: null,
      reason: `Average ${fmt(avg ?? 0)} steps is under the ${fmt(current)} target; keep it.`,
    };
  }
  if (current >= STEPS_CAP) {
    return {
      ...base,
      proposed: null,
      reason: `The step target is at the ${fmt(STEPS_CAP)} cap.`,
    };
  }
  const proposed = Math.min(current + STEPS_STEP, STEPS_CAP);
  return {
    ...base,
    proposed,
    reason: `Average ${fmt(avg)} steps reached the ${fmt(current)} target on ${logged.length} logged days; raise it to ${fmt(proposed)}.`,
  };
}

export function mifflinMaintenance(
  profile: Profile,
  weightKg: number | null,
  asOf: string
): number | null {
  const sex = profile.gender?.trim().toLowerCase();
  const isMale = sex === "male" || sex === "m";
  const isFemale = sex === "female" || sex === "f";
  if (
    weightKg === null ||
    profile.heightCm === undefined ||
    profile.birthYear === undefined ||
    !(isMale || isFemale)
  ) {
    return null;
  }
  const sexOffset = isMale ? 5 : -161;
  const age = Number(asOf.slice(0, 4)) - profile.birthYear;
  const bmr = 10 * weightKg + 6.25 * profile.heightCm - 5 * age + sexOffset;
  return Math.round(bmr * MIFFLIN_ACTIVITY);
}

export interface HonestyCheck {
  flagged: boolean;
  formulaKcal: number | null;
  gapKcal: number | null;
  measuredKcal: number | null;
}

// A formula maintenance far above the measured one usually means food is
// going unlogged, not a slow metabolism.
export function honestyCheck(
  formulaKcal: number | null,
  measuredKcal: number | null
): HonestyCheck {
  const gap =
    formulaKcal === null || measuredKcal === null
      ? null
      : formulaKcal - measuredKcal;
  return {
    formulaKcal,
    measuredKcal,
    gapKcal: gap,
    flagged: gap !== null && gap > HONESTY_GAP_KCAL,
  };
}

export interface RapidLossCheck {
  flagged: boolean;
  from: string | null;
  pctPerWeek: number | null;
  to: string | null;
}

// Flags a trend weight falling faster than 1.5% of body weight a week over
// the 14 days ending at `to`. Loss in the first 14 days of the diet (see
// dietStart) is mostly water, so the window starts no earlier than day 15
// and needs at least a week after that. The trend must reach back to the
// window's start and have a weigh-in inside it; the rate uses the span
// actually covered.
export function rapidLossCheck(
  trend: TrendPoint[],
  to: string,
  dietStart: string | null
): RapidLossCheck {
  const none = { flagged: false, pctPerWeek: null, from: null, to: null };
  const lastFortnight = shiftDate(to, -RAPID_LOSS_DAYS);
  const afterWater =
    dietStart === null
      ? lastFortnight
      : shiftDate(dietStart, WATER_WEIGHT_DAYS);
  const from = afterWater > lastFortnight ? afterWater : lastFortnight;
  if (from > shiftDate(to, -RAPID_LOSS_MIN_DAYS)) {
    return none;
  }
  const start = trend.findLast((p) => p.date <= from);
  const end = trend.findLast((p) => p.date <= to);
  if (!(start && end) || end.date <= from) {
    return none;
  }
  const weeks = (datesBetween(start.date, end.date).length - 1) / 7;
  const pctPerWeek = ((start.kg - end.kg) / start.kg / weeks) * 100;
  return {
    flagged: pctPerWeek > RAPID_LOSS_PCT_PER_WEEK,
    pctPerWeek: Math.round(pctPerWeek * 100) / 100,
    from: start.date,
    to: end.date,
  };
}
