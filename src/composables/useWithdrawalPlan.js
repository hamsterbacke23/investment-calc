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
// Entnahmephase — two strategies, always computed side by side. Both sell a share
// of the CURRENT depot each year (VPW), sized so the depot is used up exactly at
// the planning age. The withdrawal is set at the START of each year from the depot
// value then (what a person can actually do), the rest stays invested:
//
//   MIT MINIMUM (floor)   Floor + upside: first the money for your monthly minimum
//                         (net, today's purchasing power, on top of the pension) up
//                         to the planning age is set aside — sized for a POOR market
//                         (10th-percentile return over the remaining years). You draw
//                         the minimum every year, and only the capital ABOVE that
//                         reserve is drawn dynamically.
//                         Big depot → lots of upside; tight depot → it behaves like a
//                         safe fixed withdrawal. A bad market can still eat into the
//                         reserve (it stays invested), after which only the pension
//                         is left.
//                         → Income range, chance the minimum can't be held, the age
//                           it holds to in 9 of 10 markets, the highest minimum
//                           that holds in 9 of 10 markets.
//
//   OHNE MINIMUM (dynamic) Pure VPW. Never runs dry early, but income can fall
//                         below the minimum.
//                         → Income range, chance to fall below the minimum.
//
// Every € figure that leaves this module is MONTHLY and NET of tax, includes the
// net statutory pension once it runs, and comes in two flavours: nominal (the €
// that actually land in the account in that year — shown large) and real (today's
// purchasing power — shown small beneath). Fields ending in `Real` are real; the
// chart bands carry nominal p10…p90 plus the year's deflator `rf`.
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

// Same, for a withdrawal at the START of each year (annuity due): what you take
// now doesn't earn the year's return, so the share is smaller by 1/(1+g).
export function vpwRateStart(g, remaining) {
  const N = Math.max(1, remaining);
  if (N <= 1) return 1;
  return Math.min(1, vpwRate(g, N) / (1 + g));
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

// --- Reserve for the minimum (floor mode) -----------------------------------------
// Real capital needed at the start of year y to pay the remaining minimum gap (need
// minus net pension, annual, net) until the planning age if the market does poorly:
// discounted at the 10th-percentile annualised real return over the remaining m
// years, exp(μ_real + z₁₀·σ/√m) − 1 — negative for short horizons, so the reserve
// then exceeds the plain sum. Path-independent → cached per minimum.
const Z10 = -1.2816;
function floorReserve(ctx, needReal) {
  if (ctx.reserveCache && ctx.reserveCache.need === needReal) return ctx.reserveCache.arr;
  const { n, rf, pension, sigma, driftLog, i } = ctx;
  const realLog = driftLog - Math.log(1 + i);
  const gap = new Float64Array(n);
  for (let k = 0; k < n; k++) gap[k] = Math.max(0, needReal * 12 - pension[k] / rf[k]);
  const arr = new Float64Array(n);
  for (let y = 0; y < n; y++) {
    const m = n - y;
    const r = Math.exp(realLog + (Z10 * sigma) / Math.sqrt(m)) - 1;
    let pv = 0;
    let disc = 1;
    for (let k = y; k < n; k++) {
      pv += gap[k] / disc;
      disc *= 1 + r;
    }
    arr[y] = pv;
  }
  ctx.reserveCache = { need: needReal, arr };
  return arr;
}

// --- One market path ------------------------------------------------------------
// 'dynamic': sell vpwRate × (depot − bequest floor) (+ bridge pre-payment).
// 'floor':   sell what the minimum `needReal` (net, monthly, today's €) needs on top
//            of the net pension, plus vpwRate × (depot − bequest − reserve), where the
//            reserve funds the remaining minimum to the planning age in a poor market.
// Writes per-year real monthly income / real depot into `out` when given. Returns
// the first plan year in which the minimum could not be paid (0 = never; always 0
// for 'dynamic', which has no minimum).
function simulate(ctx, shockRow, mode, needReal, out) {
  const { n, rf, pension, bridge, floors, g, sigma, driftLog } = ctx;
  let depot = ctx.depot0;
  let basis = ctx.basis0;
  let shortYear = 0;
  let vorabPrev = 0; // last year's Vorabpauschale — taxed in January of this year

  const reserveReal = mode === 'floor' ? floorReserve(ctx, needReal) : null;

  for (let Y = 1; Y <= n; Y++) {
    const y = Y - 1;
    // January: the bank settles last year's Vorabpauschale (Pauschbetrag first);
    // taxed Vorabpauschale raises the basis (§19 InvStG — no double taxation).
    const tfVorab = vorabPrev * PARTIAL;
    const freeLeft = Math.max(0, FREIBETRAG - tfVorab);
    const vorabTax = Math.max(0, tfVorab - FREIBETRAG) * TAX_RATE;
    depot = Math.max(0, depot - vorabTax);
    basis += vorabPrev;
    const gainFrac = depot > basis ? (depot - basis) / depot : 0;

    // Then the year's withdrawal is fixed from the CURRENT depot — the rule a
    // person follows: read the depot, take the age's percentage (+ minimum).
    const rate = vpwRateStart(g, n - y);
    let planned;
    let minSale = 0;
    let reserve = 0;
    if (mode === 'floor') {
      const netTarget = Math.max(0, needReal * 12 * rf[y] - pension[y]);
      minSale = netTarget > 0 ? grossForNet(netTarget, gainFrac, freeLeft) : 0;
      // Capital needed for this and all later years' minimum, in this year's €.
      reserve = reserveReal[y] * rf[y];
      planned = minSale + Math.max(0, depot - floors[y] - reserve) * rate;
    } else {
      planned = Math.max(0, depot - floors[y]) * rate + bridge[y];
    }
    const sale = Math.min(planned, depot);
    const realized = sale * gainFrac;
    const saleTax = Math.max(0, realized * PARTIAL - freeLeft) * TAX_RATE;
    basis = Math.max(0, basis - (sale - realized)); // proportional average cost
    if (!shortYear && sale < minSale - 0.5) shortYear = Y;

    // Year-1 breakdown (nominal, annual) — deterministic: it only uses depot0.
    if (out && out.first && y === 0) {
      const minNet = mode === 'floor' ? Math.max(0, needReal * 12 * rf[0] - pension[0]) : 0;
      const totalNet = sale - saleTax + pension[0];
      Object.assign(out.first, {
        reserve,
        free: Math.max(0, depot - floors[0] - reserve),
        rate,
        minNet,
        pension: pension[0],
        bridge: bridge[0],
        tax: saleTax,
        totalNet,
        varNet: Math.max(0, totalNet - pension[0] - minNet),
        // The dynamic part before tax: rate × free capital (+ bridge pre-payment).
        varGross: Math.max(0, Math.min(sale, planned) - minSale),
      });
    }

    // The rest stays invested for the year.
    const after = depot - sale;
    depot = after * Math.exp(driftLog + sigma * (shockRow ? shockRow[y] : 0));
    vorabPrev = vorabpauschale(after, depot - after);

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

// Per-year percentile bands. Inputs are real; the deflator is the same for every
// path within a year, so nominal percentile = real percentile × rf exactly.
function bandsOf(byYear, startAge, rf, extra) {
  return byYear.map((arr, y) => {
    const s = arr.slice().sort();
    const nom = (p) => Math.round(percentile(s, p) * rf[y]);
    return {
      year: y + 1,
      age: startAge + y,
      rf: rf[y],
      p10: nom(10),
      p25: nom(25),
      p50: nom(50),
      p75: nom(75),
      p90: nom(90),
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
  const pooledNom = new Float64Array(n * PATHS);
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
      pooledNom[y * PATHS + p] = out.income[y] * ctx.rf[y];
      if (out.income[y] < needReal - 0.5) below = true;
    }
    if (res.shortYear === 0) neverShort++;
    if (below) belowNeed++;
    // Last age that was paid in full (the planning age if it never ran short).
    reachAge[p] = res.shortYear === 0 ? startAge + n - 1 : startAge + res.shortYear - 2;
  }

  // Income bands (nominal, monthly) also carry the net pension, the bridge
  // pre-payment and the need for that year — all nominal — for chart and tooltip.
  const incomeBands = bandsOf(incomeByYear, startAge, ctx.rf, (y) => ({
    pension: Math.round(ctx.pension[y] / 12),
    rate: mode === 'dynamic' ? vpwRateStart(ctx.g, n - y) : null,
    bridgePrepay: mode === 'dynamic' ? Math.round(ctx.bridge[y] / 12) : 0,
    ref: Math.round(needReal * ctx.rf[y]),
  }));
  const wealthBands = bandsOf(wealthByYear, startAge, ctx.rf);
  // First plan year on the median market path, split into its parts (monthly).
  const f = {};
  simulate(ctx, null, mode, needReal, { income: new Float64Array(n), wealth: new Float64Array(n), first: f });
  const rf0 = ctx.rf[0];
  const m = (v) => Math.round(v / 12);
  const mr = (v) => Math.round(v / 12 / rf0);
  const first = {
    total: m(f.totalNet), totalReal: mr(f.totalNet),
    min: m(f.minNet), minReal: mr(f.minNet),
    market: m(f.varGross), marketReal: mr(f.varGross),
    // Tax the bank withholds on the dynamic part (the minimum is net already).
    marketTax: m(f.varGross) - m(f.varNet),
    taxShare: f.varGross > 0 ? (f.varGross - f.varNet) / f.varGross : 0,
    pension: m(f.pension), pensionReal: mr(f.pension),
    tax: m(f.tax),
    ratePct: f.rate * 100,
    free: Math.round(f.free), freeReal: Math.round(f.free / rf0),
    reserve: Math.round(f.reserve), reserveReal: Math.round(f.reserve / rf0),
  };
  const pooledSorted = pooled.sort();
  const pooledNomSorted = pooledNom.sort();
  const reachSorted = reachAge.sort();
  const endRf = ctx.rf[n - 1];
  const medianEndReal = Math.round(percentile(wealthByYear[n - 1].slice().sort(), 50));

  // The yearly rule to follow in real life: read the depot once a year, take the
  // age's percentage of what's free (above the reserve / Rest), add the minimum.
  const reserveArr = mode === 'floor' ? floorReserve(ctx, needReal) : null;
  const rule = Array.from({ length: n }, (_, y) => ({
    age: startAge + y,
    ratePct: vpwRateStart(ctx.g, n - y) * 100,
    reserve: reserveArr ? Math.round(reserveArr[y] * ctx.rf[y]) : 0,
    minMonthly: mode === 'floor' ? Math.round(Math.max(0, needReal * 12 * ctx.rf[y] - ctx.pension[y]) / 12) : 0,
    keep: Math.round(ctx.floors[y]),
    bridgeMonthly: mode === 'dynamic' ? Math.round(ctx.bridge[y] / 12) : 0,
    pensionMonthly: Math.round(ctx.pension[y] / 12),
    depotTypical: Math.round(y === 0 ? ctx.depot0 : wealthBands[y - 1].p50),
  }));

  return {
    first,
    rule,
    incomeBands,
    wealthBands,
    neverShortPct: (neverShort / PATHS) * 100,
    belowNeedPct: (belowNeed / PATHS) * 100,
    // "In 9 von 10 Fällen reicht das Depot mindestens bis Alter …"
    safeReachAge: Math.floor(percentile(reachSorted, 100 - SAFE_SHARE * 100)),
    medianEndReal,
    medianEnd: Math.round(medianEndReal * endRf),
    // Income "in a typical year", pooled over all years and paths — nominal (what
    // lands in the account that year) and real, each from its own distribution.
    incomeLow: Math.round(percentile(pooledNomSorted, 5)),
    incomeMedian: Math.round(percentile(pooledNomSorted, 50)),
    incomeHigh: Math.round(percentile(pooledNomSorted, 95)),
    incomeLowReal: Math.round(percentile(pooledSorted, 5)),
    incomeMedianReal: Math.round(percentile(pooledSorted, 50)),
    incomeHighReal: Math.round(percentile(pooledSorted, 95)),
  };
}

// Highest monthly minimum the floor strategy holds until the planning age in at
// least 9 of 10 market paths (bisection; each test stops early on failure).
function solveSafeNeed(ctx) {
  const allowedFails = Math.floor(PATHS * (1 - SAFE_SHARE));
  const lasts = (need) => {
    let fails = 0;
    for (let p = 0; p < PATHS; p++) {
      if (simulate(ctx, ctx.shocks[p], 'floor', need, null).shortYear !== 0 && ++fails > allowedFails) return false;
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
  needStart: 0,
  startAge: 0,
  endAge: 0,
  years: 0,
  depot: 0,
  depotReal: 0,
  pensionNetMonthly: 0,
  pensionNetStart: 0,
  pensionStartAge: 0,
  hasPension: false,
  floor: null,
  dynamic: null,
};

// The full computation. Exported so tests can run it synchronously.
export function computeWithdrawalPlan() {
  const ctx = buildContext();
  if (!ctx) return EMPTY;
  const need = Math.max(0, Number(monthlyNeed.value) || 0);
  const floor = runStrategy(ctx, 'floor', need);
  const dynamic = runStrategy(ctx, 'dynamic', need);
  const rf0 = ctx.rf[0];
  const safeNeed = solveSafeNeed(ctx);
  const pensionIdx = Math.min(ctx.n - 1, ctx.yearsUntilPension);
  return {
    ready: true,
    // Real inputs (today's €) and their nominal value in the first plan year.
    need,
    needStart: Math.round(need * rf0),
    startAge: ctx.startAge,
    endAge: ctx.startAge + ctx.n - 1,
    years: ctx.n,
    depot: Math.round(ctx.depot0),
    depotReal: Math.round(ctx.depot0 / rf0),
    pensionNetMonthly: ctx.pNet.monthly,
    // Net pension in the € of the year it starts.
    pensionNetStart: Math.round(ctx.pNet.monthly * ctx.rf[pensionIdx]),
    pensionKvpvRate: ctx.pNet.kvpvRate,
    pensionTaxRate: ctx.pNet.taxRate,
    pensionStartAge: ctx.startAge + ctx.yearsUntilPension,
    hasPension: ctx.pNet.monthly > 0,
    bridgeActive: ctx.bridgeActive,
    bequestReal: ctx.bequestReal,
    startRatePct: vpwRateStart(ctx.g, ctx.n) * 100,
    vpwReturnPct: ctx.g * 100,
    floor: {
      ...floor,
      // Chance the minimum can no longer be paid before the planning age.
      emptyPct: 100 - floor.neverShortPct,
      safeNeedReal: safeNeed,
      safeNeed: Math.round(safeNeed * rf0),
    },
    dynamic,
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
