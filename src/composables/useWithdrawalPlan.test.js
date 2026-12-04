import { describe, it, expect, beforeEach } from 'vitest';
import { computeWithdrawalPlan, vpwRate, vpwRateStart } from './useWithdrawalPlan.js';
import {
  initialCapital,
  durationYears,
  reinvestGains,
  inflationRate,
  yieldPhases,
  transactions,
  monthlyNeed,
  withdrawalPlanYears,
  bequest,
  withdrawalReturnRate,
  withdrawalVolatility,
  etfCostRate,
  pensionMonthly,
  pensionStartAge,
  withdrawalStartAge,
  pensionHasChildren,
  bridgeIncome,
} from './useInvestmentStore.js';

// Pin a known starting depot: no deposits, 0 % growth over 1 year ⇒ depot0 = initialCapital.
function baseScenario() {
  initialCapital.value = 500000;
  durationYears.value = 1;
  reinvestGains.value = true;
  inflationRate.value = 2.5;
  yieldPhases.value = [{ id: 1, startYear: 1, endYear: 1, rateMin: 0, rateMax: 0, customDuration: false }];
  transactions.value = [];
  monthlyNeed.value = 1500;
  withdrawalPlanYears.value = 30;
  withdrawalReturnRate.value = 6;
  etfCostRate.value = 0.2;
  withdrawalVolatility.value = 15;
  bequest.value = 0;
  pensionMonthly.value = 0;
  pensionStartAge.value = 67;
  withdrawalStartAge.value = 60;
  pensionHasChildren.value = true;
  bridgeIncome.value = false;
}

beforeEach(baseScenario);

describe('VPW amortisation rate', () => {
  it('matches the formula and the g=4,4 % / N=30 control (~6,1 %)', () => {
    expect(vpwRate(0.044, 30)).toBeCloseTo(0.0607, 3);
    expect(vpwRate(0, 25)).toBeCloseTo(1 / 25, 6); // g=0 → 1/N annuity
  });

  it('rises as the horizon shrinks and caps at 100 % in the final year', () => {
    expect(vpwRate(0.04, 30)).toBeLessThan(vpwRate(0.04, 10));
    expect(vpwRate(0.04, 10)).toBeLessThan(vpwRate(0.04, 2));
    expect(vpwRate(0.04, 1)).toBe(1);
    expect(vpwRate(0.04, 0)).toBe(1);
  });
});

describe('Withdrawal at the start of the year', () => {
  it('uses the annuity-due share, smaller by 1/(1+g), and 100 % in the last year', () => {
    expect(vpwRateStart(0.04, 30)).toBeCloseTo(vpwRate(0.04, 30) / 1.04, 9);
    expect(vpwRateStart(0, 25)).toBeCloseTo(1 / 25, 9);
    expect(vpwRateStart(0.04, 1)).toBe(1);
  });

  it('year 1 is fixed from the starting depot — no market luck involved', () => {
    for (const s of [computeWithdrawalPlan().floor, computeWithdrawalPlan().dynamic]) {
      const y1 = s.incomeBands[0];
      expect(y1.p90 - y1.p10).toBeLessThanOrEqual(1);
    }
  });

  it('the year-1 breakdown adds up, and the yearly rule reproduces it', () => {
    monthlyNeed.value = 1200;
    const plan = computeWithdrawalPlan();
    for (const mode of ['floor', 'dynamic']) {
      const { first, rule, incomeBands } = plan[mode];
      expect(Math.abs(first.min + first.market - first.marketTax + first.pension - first.total)).toBeLessThanOrEqual(2);
      expect(Math.abs(first.total - incomeBands[0].p50)).toBeLessThanOrEqual(1);
      // Rule: minimum + rate × (depot − reserve) / 12 — gross, so ≥ the net amount.
      const r = rule[0];
      const gross = (mode === 'floor' ? r.minMonthly : 0) + (Math.max(0, plan.depot - r.reserve) * r.ratePct) / 100 / 12;
      expect(Math.abs(gross - (first.min + first.market))).toBeLessThanOrEqual(2);
    }
  });
});

describe('Dynamisch mit Minimum', () => {
  it('never pays less than the minimum while the depot lasts — and more in good years', () => {
    monthlyNeed.value = 1200;
    const { floor, dynamic } = computeWithdrawalPlan();
    const y1 = floor.incomeBands[0];
    expect(Math.round(y1.p10 / y1.rf)).toBeGreaterThanOrEqual(1200);
    // Upside: good markets pay above the minimum (from year 2 — year 1 is fixed
    // from the starting depot), like the pure dynamic strategy.
    const y2 = floor.incomeBands[1];
    expect(Math.round(y2.p90 / y2.rf)).toBeGreaterThan(1200);
    expect(floor.incomeHighReal).toBeGreaterThan(1200);
    // The reserve protects the bottom: bad years pay more than pure dynamic, and the
    // minimum is missed far less often than pure dynamic falls below it.
    expect(floor.incomeLowReal).toBeGreaterThan(dynamic.incomeLowReal);
    expect(floor.emptyPct).toBeLessThan(dynamic.belowNeedPct);
  });

  it('a big depot keeps the minimum safe AND pays well above it (floor + upside)', () => {
    monthlyNeed.value = 600;
    const { floor } = computeWithdrawalPlan();
    expect(floor.emptyPct).toBeLessThan(5);
    expect(floor.incomeMedianReal).toBeGreaterThan(1200);
  });

  it('a higher minimum empties the depot more often and earlier', () => {
    monthlyNeed.value = 1000;
    const low = computeWithdrawalPlan().floor;
    monthlyNeed.value = 2500;
    const high = computeWithdrawalPlan().floor;
    expect(high.emptyPct).toBeGreaterThan(low.emptyPct);
    expect(high.safeReachAge).toBeLessThanOrEqual(low.safeReachAge);
  });

  it('the highest "safe" minimum really holds in ~9 of 10 markets', () => {
    const { floor: probe } = computeWithdrawalPlan();
    monthlyNeed.value = probe.safeNeedReal;
    const atSafe = computeWithdrawalPlan().floor;
    expect(atSafe.emptyPct).toBeLessThanOrEqual(10);
    expect(atSafe.emptyPct).toBeGreaterThan(5); // it is a ceiling, not a wide margin
    expect(atSafe.safeReachAge).toBe(89);
  });

  it('a minimum of 0 is the same as pure dynamic', () => {
    monthlyNeed.value = 0;
    const { floor, dynamic } = computeWithdrawalPlan();
    expect(floor.emptyPct).toBe(0);
    expect(floor.incomeMedian).toBe(dynamic.incomeMedian);
    expect(floor.incomeLow).toBe(dynamic.incomeLow);
  });

  it('is deterministic — identical inputs give identical results', () => {
    const a = computeWithdrawalPlan();
    const b = computeWithdrawalPlan();
    expect(b.floor.emptyPct).toBe(a.floor.emptyPct);
    expect(b.floor.safeNeed).toBe(a.floor.safeNeed);
    expect(b.dynamic.incomeMedian).toBe(a.dynamic.incomeMedian);
  });
});

describe('Dynamische Entnahme', () => {
  it('yields an income RANGE and draws the depot down to ~0', () => {
    const { dynamic } = computeWithdrawalPlan();
    expect(dynamic.incomeHigh).toBeGreaterThan(dynamic.incomeMedian);
    expect(dynamic.incomeMedian).toBeGreaterThan(dynamic.incomeLow);
    expect(dynamic.incomeLow).toBeGreaterThan(0);
    expect(dynamic.medianEndReal).toBeLessThan(500000 * 0.05);
    expect(dynamic.incomeBands[10].p90).toBeGreaterThan(dynamic.incomeBands[10].p10);
  });

  it('keeps the median income roughly flat in real terms (auto-calibrated g)', () => {
    const { dynamic } = computeWithdrawalPlan();
    const real = (b) => b.p50 / b.rf;
    const first = real(dynamic.incomeBands[0]);
    const last = real(dynamic.incomeBands[dynamic.incomeBands.length - 1]);
    // Only the rising taxable-gain share lets it slip a little — no halving.
    expect(last / first).toBeGreaterThan(0.8);
    expect(last / first).toBeLessThan(1.1);
  });

  it('a higher need is missed more often', () => {
    monthlyNeed.value = 800;
    const low = computeWithdrawalPlan().dynamic.belowNeedPct;
    monthlyNeed.value = 2500;
    const high = computeWithdrawalPlan().dynamic.belowNeedPct;
    expect(high).toBeGreaterThan(low);
  });

  it('a bequest target leaves that much (real) in the median', () => {
    bequest.value = 100000;
    const { dynamic } = computeWithdrawalPlan();
    expect(dynamic.medianEndReal).toBeGreaterThan(80000);
  });

  it('the income bridge smooths the pension step', () => {
    pensionMonthly.value = 1300;
    withdrawalStartAge.value = 59;
    pensionStartAge.value = 63;
    const at = (ib, age) => {
      const b = ib.find((x) => x.age === age);
      return b.p50 / b.rf; // real, so inflation doesn't masquerade as a step
    };
    bridgeIncome.value = false;
    const no = computeWithdrawalPlan().dynamic.incomeBands;
    bridgeIncome.value = true;
    const br = computeWithdrawalPlan().dynamic.incomeBands;
    expect(at(br, 61)).toBeGreaterThan(at(no, 61));
    const stepNo = Math.abs(at(no, 63) / at(no, 62) - 1);
    const stepBr = Math.abs(at(br, 63) / at(br, 62) - 1);
    expect(stepBr).toBeLessThan(stepNo);
    expect(stepBr).toBeLessThan(0.05);
  });
});

describe('nominal vs. real', () => {
  it('every nominal figure is the real one inflated to its year', () => {
    const plan = computeWithdrawalPlan();
    const rf0 = plan.floor.incomeBands[0].rf;
    const rfEnd = plan.floor.wealthBands.at(-1).rf;
    // Withdrawal starts after the 1-year growth phase → year 1 is 1 year out.
    expect(rf0).toBeCloseTo(1.025, 6);
    expect(plan.needStart).toBe(Math.round(1500 * rf0));
    expect(plan.depot).toBe(500000);
    expect(plan.depotReal).toBe(Math.round(500000 / rf0));
    expect(Math.abs(plan.floor.safeNeed - plan.floor.safeNeedReal * rf0)).toBeLessThanOrEqual(1);
    expect(Math.abs(plan.floor.medianEnd - plan.floor.medianEndReal * rfEnd)).toBeLessThanOrEqual(1);
    // Nominal incomes are later-year € → above their real counterparts.
    expect(plan.dynamic.incomeMedian).toBeGreaterThan(plan.dynamic.incomeMedianReal);
  });
});

describe('Rente', () => {
  it('is taxed and covers part of the need', () => {
    pensionMonthly.value = 1500;
    pensionStartAge.value = 60; // active from year 1
    const plan = computeWithdrawalPlan();
    expect(plan.hasPension).toBe(true);
    expect(plan.pensionNetMonthly).toBeGreaterThan(1500 * 0.8);
    expect(plan.pensionNetMonthly).toBeLessThan(1500);
    // The pension carries most of the 1.500 € need → the depot almost never runs dry.
    expect(plan.floor.emptyPct).toBeLessThan(5);
  });
});

it('returns an empty plan when there is no capital', () => {
  initialCapital.value = 0;
  const plan = computeWithdrawalPlan();
  expect(plan.ready).toBe(false);
  expect(plan.floor).toBeNull();
});
