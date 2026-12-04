import { computed, shallowRef, watch } from 'vue';
import {
  monthlyNeed,
  bequest,
  withdrawalPlanYears,
  withdrawalReturnRate,
  pensionMonthly,
  pensionStartAge,
  withdrawalStartAge,
  pensionHasChildren,
  bridgeIncome,
  withdrawalVolatility,
  etfCostRate,
  durationYears,
  inflationRate,
} from './useInvestmentStore.js';
import {
  TEILFREISTELLUNG,
  TAX_RATE,
  FREIBETRAG,
  einkommensteuer,
  besteuerungsanteil,
  WK_PAUSCHBETRAG_RENTE,
  kvpvRate,
  vorabpauschale,
} from '../utils/tax.js';
import { finalBalance, totalInvested } from './useGrowthCalculations.js';
import { normalShockMatrix } from '../utils/random.js';

// =============================================================================
// Entnahmephase — two strategies, always computed side by side:
//
//   FEST (fixed)     You take your monthly need (net, today's purchasing power,
//                    inflation-adjusted every year) until the depot runs dry.
//                    → How likely is it to run dry? Until what age does it last
//                      in 9 of 10 markets? What is left over?
//
//   DYNAMISCH (VPW)  Each year you sell a share of the CURRENT depot, sized so the
//                    depot is used up exactly at the planning age. It never runs
//                    dry early, but your income moves with the market.
//                    → In what range does your income lie? How likely is it to
//                      fall below your need in some year?
//
// Every € figure that leaves this module is MONTHLY, NET of tax and in TODAY'S
// purchasing power, and includes the net statutory pension once it runs.
// =============================================================================

// 1.000 paths give stable percentiles; the seeded shock matrix makes every run
// deterministic (same inputs → same result, required for share links).
const PATHS = 1000;
const SOLVE_ITERS = 24;
const SAFE_SHARE = 0.9; // "in 9 von 10 Fällen"

const currentYear = new Date().getFullYear();

// VPW amortisation rate for `remaining` years at assumed (real) return g.
// rate = g / (1 − (1+g)^−N); → 1/N for g=0; capped at 1 (last year takes all).
export function vpwRate(g, remaining) {
  const N = Math.max(1, remaining);
  if (N <= 1) return 1;
  const r = Math.abs(g) < 1e-9 ? 1 / N : g / (1 - Math.pow(1 + g, -N));
  return Math.min(1, Math.max(0, r));
}

// --- Taxes on one year's sale ------------------------------------------------
// Teilfreistellung first, then the Sparerpauschbetrag, then 26,375 %. The
// Pauschbetrag is used by the Vorabpauschale first and the remainder shelters the
// realised gain of the sale. (The year's TOTAL tax is identical to any other split;
// this order just makes the sale's tax invertible in closed form, see grossForNet.)
const PARTIAL = 1 - TEILFREISTELLUNG;

// Gross sale needed so that `net` arrives after tax. a = taxable share of each
// sold euro; freeLeft = Pauschbetrag not used by the Vorabpauschale.
function grossForNet(net, gainFrac, freeLeft) {
  const a = gainFrac * PARTIAL;
  if (a * net <= freeLeft) return net;
  return (net - TAX_RATE * freeLeft) / (1 - TAX_RATE * a);
}

// --- Net statutory pension ------------------------------------------------------
// Gross (today's €) minus KV/PV minus income tax (§32a on the taxable share).
// Simplification: §32a assumed inflation-indexed, frozen Rentenfreibetrag ignored
// → late-year net pension marginally optimistic.
export function pensionNet() {
  const pmToday = Math.max(0, Number(pensionMonthly.value) || 0);
  if (pmToday <= 0) return { monthly: 0, factor: 0, kvpvRate: 0, taxRate: 0 };
  const yearsUntilPension = Math.max(0, pensionStartAge.value - withdrawalStartAge.value);
  const rentenbeginnYear = currentYear + durationYears.value + yearsUntilPension;
  const kv = kvpvRate(pensionHasChildren.value);
  const grossAnnual = pmToday * 12;
  const kvpvAmount = grossAnnual * kv;
  // KV/PV-Beiträge sind als Sonderausgaben abziehbar → mindern das z.v.E.
  const zvE = Math.max(0, grossAnnual * besteuerungsanteil(rentenbeginnYear) - WK_PAUSCHBETRAG_RENTE - kvpvAmount);
  const netAnnual = grossAnnual - kvpvAmount - einkommensteuer(zvE);
  return {
    monthly: Math.round(netAnnual / 12),
    factor: netAnnual / grossAnnual,
    kvpvRate: kv,
    taxRate: (grossAnnual - kvpvAmount - netAnnual) / grossAnnual,
  };
}

// --- Shared inputs for one computation -----------------------------------------
function buildContext() {
  const depot0 = Number(finalBalance.value) || 0;
  if (depot0 <= 0) return null;
  const n = Math.max(1, Math.round(withdrawalPlanYears.value));
  const i = inflationRate.value / 100;
  const startAge = Math.round(withdrawalStartAge.value);

  // Market: lognormal yearly growth whose arithmetic mean is 1 + (return − cost).
  const muNet = (withdrawalReturnRate.value - etfCostRate.value) / 100;
  const sigma = Math.max(0, withdrawalVolatility.value / 100);
  const driftLog = Math.log(1 + Math.max(-0.99, muNet)) - 0.5 * sigma * sigma;
  // VPW sizing return = the simulation's MEDIAN real growth. With it, the median
  // dynamic income stays flat in real terms instead of drifting down (a too-high
  // g front-loads income; a too-low one back-loads it).
  const g = Math.exp(driftLog) / (1 + i) - 1;

  // Deflator: plan year Y lies durationYears + Y − 1 years after "today".
  const rf = new Float64Array(n);
  for (let Y = 1; Y <= n; Y++) rf[Y - 1] = Math.pow(1 + i, durationYears.value + Y - 1);

  // Net pension per plan year (nominal, annual).
  const pNet = pensionNet();
  const yearsUntilPension = Math.max(0, Math.round(pensionStartAge.value) - startAge);
  const pension = new Float64Array(n);
  if (pNet.monthly > 0) {
    for (let Y = yearsUntilPension + 1; Y <= n; Y++) pension[Y - 1] = pNet.monthly * 12 * rf[Y - 1];
  }

  // Dynamic only: optional income bridge — before the pension starts the depot
  // pre-pays ~the later net pension so income doesn't jump at Rentenbeginn.
  const bridge = new Float64Array(n);
  const bridgeActive = !!bridgeIncome.value && pNet.monthly > 0 && yearsUntilPension > 0 && yearsUntilPension < n;
  if (bridgeActive) {
    for (let Y = 1; Y <= yearsUntilPension; Y++) bridge[Y - 1] = pNet.monthly * 12 * rf[Y - 1];
  }

  // Dynamic only: inflation-tracked "Rest am Ende" the VPW draw amortises down to.
  const bequestReal = Math.max(0, Number(bequest.value) || 0);
  const floors = new Float64Array(n);
  if (bequestReal > 0) for (let Y = 1; Y <= n; Y++) floors[Y - 1] = bequestReal * rf[Y - 1];

  return {
    depot0,
    basis0: Math.min(Number(totalInvested.value) || 0, depot0),
    n, i, startAge, g, sigma, driftLog, rf, pension, bridge, floors,
    bridgeActive, bequestReal, pNet, yearsUntilPension,
    shocks: normalShockMatrix(PATHS, n),
  };
}

// --- One market path ------------------------------------------------------------
// mode 'fixed': sell what is needed for `needReal` (net, monthly, today's €) minus the
// net pension; 'dynamic': sell vpwRate × (depot − floor) (+ bridge pre-payment).
// Writes per-year real monthly income / real depot into `out` when given. Returns
// the first plan year in which the planned sale could not be paid in full (0 = never).
function simulate(ctx, shockRow, mode, needReal, out) {
  const { n, rf, pension, bridge, floors, g, sigma, driftLog } = ctx;
  let depot = ctx.depot0;
  let basis = ctx.basis0;
  let shortYear = 0;

  for (let Y = 1; Y <= n; Y++) {
    const y = Y - 1;
    const depotStart = depot;
    const grown = depot * Math.exp(driftLog + sigma * (shockRow ? shockRow[y] : 0));
    const vorab = vorabpauschale(depotStart, grown - depotStart);
    const gainFrac = grown > basis ? (grown - basis) / grown : 0;
    const tfVorab = vorab * PARTIAL;
    const freeLeft = Math.max(0, FREIBETRAG - tfVorab);
    const vorabTax = Math.max(0, tfVorab - FREIBETRAG) * TAX_RATE;

    let planned;
    if (mode === 'fixed') {
      const netTarget = Math.max(0, needReal * 12 * rf[y] - pension[y]);
      planned = netTarget > 0 ? grossForNet(netTarget, gainFrac, freeLeft) : 0;
    } else {
      planned = Math.max(0, grown - floors[y]) * vpwRate(g, n - y) + bridge[y];
    }
    const sale = Math.min(planned, Math.max(0, grown));
    const realized = sale * gainFrac;
    const saleTax = Math.max(0, realized * PARTIAL - freeLeft) * TAX_RATE;
    // Proportional average-cost method; taxed Vorabpauschale raises the basis
    // (§19 InvStG — no double taxation on the later sale).
    basis = Math.max(0, basis - (sale - realized)) + vorab;
    depot = Math.max(0, grown - sale - vorabTax);
    if (!shortYear && sale < planned - 0.5) shortYear = Y;

    if (out) {
      out.income[y] = (sale - saleTax + pension[y]) / rf[y] / 12;
      out.wealth[y] = depot / rf[y];
    }
  }
  return { shortYear, endReal: depot / rf[n - 1] };
}

// Linear-interpolated percentile of an ascending-sorted typed array.
function percentile(sorted, p) {
  const len = sorted.length;
  if (len === 0) return 0;
  const idx = (p / 100) * (len - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function bandsOf(byYear, startAge, extra) {
  return byYear.map((arr, y) => {
    const s = arr.slice().sort();
    return {
      year: y + 1,
      age: startAge + y,
      p10: Math.round(percentile(s, 10)),
      p25: Math.round(percentile(s, 25)),
      p50: Math.round(percentile(s, 50)),
      p75: Math.round(percentile(s, 75)),
      p90: Math.round(percentile(s, 90)),
      ...(extra ? extra(y) : {}),
    };
  });
}

// Run every path for one strategy and aggregate.
function runStrategy(ctx, mode, needReal) {
  const { n, startAge } = ctx;
  const incomeByYear = Array.from({ length: n }, () => new Float64Array(PATHS));
  const wealthByYear = Array.from({ length: n }, () => new Float64Array(PATHS));
  const pooled = new Float64Array(n * PATHS);
  const reachAge = new Float64Array(PATHS);
  const out = { income: new Float64Array(n), wealth: new Float64Array(n) };
  let neverShort = 0;
  let belowNeed = 0;

  for (let p = 0; p < PATHS; p++) {
    const res = simulate(ctx, ctx.shocks[p], mode, needReal, out);
    let below = false;
    for (let y = 0; y < n; y++) {
      incomeByYear[y][p] = out.income[y];
      wealthByYear[y][p] = out.wealth[y];
      pooled[y * PATHS + p] = out.income[y];
      if (out.income[y] < needReal - 0.5) below = true;
    }
    if (res.shortYear === 0) neverShort++;
    if (below) belowNeed++;
    // Last age that was paid in full (the planning age if it never ran short).
    reachAge[p] = res.shortYear === 0 ? startAge + n - 1 : startAge + res.shortYear - 2;
  }

  const pensionMonthlyReal = (y) => Math.round(ctx.pension[y] / ctx.rf[y] / 12);
  const incomeBands = bandsOf(incomeByYear, startAge, (y) => ({
    pension: pensionMonthlyReal(y),
    rate: mode === 'dynamic' ? vpwRate(ctx.g, n - y) : null,
    bridgePrepay: mode === 'dynamic' ? Math.round(ctx.bridge[y] / ctx.rf[y] / 12) : 0,
  }));
  const wealthBands = bandsOf(wealthByYear, startAge);
  const pooledSorted = pooled.sort();
  const reachSorted = reachAge.sort();

  return {
    incomeBands,
    wealthBands,
    neverShortPct: (neverShort / PATHS) * 100,
    belowNeedPct: (belowNeed / PATHS) * 100,
    // "In 9 von 10 Fällen reicht das Depot mindestens bis Alter …"
    safeReachAge: Math.floor(percentile(reachSorted, 100 - SAFE_SHARE * 100)),
    medianEndReal: wealthBands[n - 1].p50,
    // Income "in a typical year", pooled over all years and paths.
    incomeLow: Math.round(percentile(pooledSorted, 5)),
    incomeMedian: Math.round(percentile(pooledSorted, 50)),
    incomeHigh: Math.round(percentile(pooledSorted, 95)),
  };
}

// Largest monthly need the fixed strategy pays in full until the planning age in
// at least 9 of 10 market paths (bisection; each test stops early on failure).
function solveSafeNeed(ctx) {
  const allowedFails = Math.floor(PATHS * (1 - SAFE_SHARE));
  const lasts = (need) => {
    let fails = 0;
    for (let p = 0; p < PATHS; p++) {
      if (simulate(ctx, ctx.shocks[p], 'fixed', need, null).shortYear !== 0 && ++fails > allowedFails) return false;
    }
    return true;
  };
  let lo = 0;
  let hi = ctx.depot0 / ctx.rf[0] / 12 + ctx.pNet.monthly; // whole depot in one month
  for (let it = 0; it < SOLVE_ITERS; it++) {
    const mid = (lo + hi) / 2;
    if (lasts(mid)) lo = mid;
    else hi = mid;
  }
  return Math.floor(lo / 10) * 10; // round down to 10 € — it is a ceiling
}

const EMPTY = {
  ready: false,
  need: 0,
  startAge: 0,
  endAge: 0,
  years: 0,
  depotReal: 0,
  pensionNetMonthly: 0,
  pensionStartAge: 0,
  hasPension: false,
  fixed: null,
  dynamic: null,
};

// The full computation. Exported so tests can run it synchronously.
export function computeWithdrawalPlan() {
  const ctx = buildContext();
  if (!ctx) return EMPTY;
  const need = Math.max(0, Number(monthlyNeed.value) || 0);
  const fixed = runStrategy(ctx, 'fixed', need);
  const dynamic = runStrategy(ctx, 'dynamic', need);
  return {
    ready: true,
    need,
    startAge: ctx.startAge,
    endAge: ctx.startAge + ctx.n - 1,
    years: ctx.n,
    depotReal: Math.round(ctx.depot0 / ctx.rf[0]),
    pensionNetMonthly: ctx.pNet.monthly,
    pensionKvpvRate: ctx.pNet.kvpvRate,
    pensionTaxRate: ctx.pNet.taxRate,
    pensionStartAge: ctx.startAge + ctx.yearsUntilPension,
    hasPension: ctx.pNet.monthly > 0,
    bridgeActive: ctx.bridgeActive,
    bequestReal: ctx.bequestReal,
    fixed: {
      ...fixed,
      emptyPct: 100 - fixed.neverShortPct,
      safeNeed: solveSafeNeed(ctx),
    },
    dynamic: {
      ...dynamic,
      startRatePct: vpwRate(ctx.g, ctx.n) * 100,
      vpwReturnPct: ctx.g * 100,
    },
  };
}

// The Monte-Carlo run is the heaviest work in the app; recompute on a short
// debounce so dragging a slider doesn't jank (worst on mobile). The first change
// (store hydration from URL/localStorage) runs eagerly to avoid a flash.
const planRef = shallowRef(computeWithdrawalPlan());
let recomputeTimer = null;
let primed = false;
watch(
  [
    finalBalance, totalInvested, monthlyNeed, bequest, withdrawalPlanYears, withdrawalReturnRate,
    pensionMonthly, pensionStartAge, withdrawalStartAge, pensionHasChildren,
    bridgeIncome, withdrawalVolatility, etfCostRate, durationYears, inflationRate,
  ],
  () => {
    if (!primed) {
      primed = true;
      planRef.value = computeWithdrawalPlan();
      return;
    }
    clearTimeout(recomputeTimer);
    recomputeTimer = setTimeout(() => {
      planRef.value = computeWithdrawalPlan();
    }, 160);
  },
);

export const withdrawalPlan = computed(() => planRef.value);
