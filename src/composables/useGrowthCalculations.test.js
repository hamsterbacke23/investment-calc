import { describe, it, expect, beforeEach } from 'vitest';
import {
  initialCapital,
  durationYears,
  reinvestGains,
  yieldPhases,
  transactions,
  returnScenario,
} from './useInvestmentStore.js';
import { finalBalance, totalInvested, finalBalanceWorst, finalBalanceBest } from './useGrowthCalculations.js';

// Closed form: lump sum + annuity due (deposit at the start of each month),
// monthly rate geometric from the annual rate.
function closedForm(ic, monthly, years, r) {
  const m = Math.pow(1 + r, 1 / 12) - 1;
  const n = years * 12;
  return ic * Math.pow(1 + r, years) + monthly * ((Math.pow(1 + m, n) - 1) / m) * (1 + m);
}

beforeEach(() => {
  initialCapital.value = 30000;
  durationYears.value = 15;
  reinvestGains.value = true;
  returnScenario.value = 'avg';
  yieldPhases.value = [{ id: 1, startYear: 1, endYear: 15, rateMin: 4, rateMax: 10, customDuration: false }];
  transactions.value = [
    { id: 1, name: 'Sparplan', amount: 500, type: 'monthly', startYear: 1, endYear: 15, customDuration: false },
  ];
});

describe('growth projection', () => {
  it('matches the closed-form future value for avg / worst / best', () => {
    expect(finalBalance.value).toBe(Math.round(closedForm(30000, 500, 15, 0.07)));
    expect(finalBalanceWorst.value).toBe(Math.round(closedForm(30000, 500, 15, 0.04)));
    expect(finalBalanceBest.value).toBe(Math.round(closedForm(30000, 500, 15, 0.1)));
    expect(totalInvested.value).toBe(120000);
  });

  it('does not count a custom Sparplan beyond a shortened Laufzeit as invested', () => {
    transactions.value = [
      { id: 1, name: 'Sparplan', amount: 500, type: 'monthly', startYear: 1, endYear: 20, customDuration: true },
    ];
    expect(totalInvested.value).toBe(30000 + 500 * 12 * 15);
  });

  it('does not count a one-time deposit after the Laufzeit as invested', () => {
    transactions.value = [
      { id: 1, name: 'Bonus', amount: 10000, type: 'once', startYear: 20, endYear: 20, customDuration: true },
    ];
    expect(totalInvested.value).toBe(30000);
  });

  it('treats a cleared input as 0 instead of turning everything into NaN', () => {
    transactions.value[0].amount = '';
    expect(Number.isFinite(finalBalance.value)).toBe(true);
    expect(totalInvested.value).toBe(30000);
    initialCapital.value = '';
    transactions.value[0].amount = 500;
    expect(Number.isFinite(finalBalance.value)).toBe(true);
    expect(totalInvested.value).toBe(90000);
  });
});
