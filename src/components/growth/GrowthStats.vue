<script setup>
import { inflationRate, durationYears, returnScenario } from '../../composables/useInvestmentStore.js';
import {
  totalInvested,
  finalBalance,
  finalBalanceReal,
  finalBalanceWorst,
  finalBalanceBest,
  hasReturnBand,
} from '../../composables/useGrowthCalculations.js';
import { withdrawalPlan } from '../../composables/useWithdrawalPlan.js';
import { formatEUR, inflationAdjusted } from '../../utils/tax.js';
import MoneyPair from '../MoneyPair.vue';

const toReal = (v) => inflationAdjusted(v, inflationRate.value, durationYears.value);

const scenarioLabel = { worst: 'Worst Case', avg: 'Mittelwert', best: 'Best Case' };
</script>

<template>
  <div class="stats-grid stats-grid--split">
    <div class="stat-card">
      <label>Eingezahlt insgesamt</label>
      <h2>{{ formatEUR(totalInvested) }}</h2>
    </div>

    <div class="stat-card highlighted final-balance-card">
      <label>
        Endkapital
        <span v-if="hasReturnBand" class="scenario-tag">{{ scenarioLabel[returnScenario] }}</span>
      </label>
      <h2 class="final-balance-headline">{{ formatEUR(finalBalance) }}</h2>

      <dl class="balance-breakdown">
        <div class="breakdown-row">
          <dt>Heutige Kaufkraft</dt>
          <dd>
            <span class="delta">bei {{ inflationRate.toFixed(1).replace('.', ',') }} % Inflation über {{ durationYears }} Jahre</span>
            <span class="amount">{{ formatEUR(finalBalanceReal) }}</span>
          </dd>
        </div>
        <div v-if="hasReturnBand" class="breakdown-row">
          <dt>Bandbreite <span class="muted">Worst – Best</span></dt>
          <dd>
            <span class="delta">je nach Renditeverlauf</span>
            <span class="amount amount--range">
              <MoneyPair
                :nominal="`${formatEUR(finalBalanceWorst)} – ${formatEUR(finalBalanceBest)}`"
                :real="`${formatEUR(toReal(finalBalanceWorst))} – ${formatEUR(toReal(finalBalanceBest))}`"
              />
            </span>
          </dd>
        </div>
      </dl>
    </div>
  </div>

  <RouterLink to="/withdrawal" class="withdrawal-cta">
    <div class="cta-text">
      <span class="cta-label">Entnahmephase planen</span>
      <!-- Both strategies in one line, all monthly · net · today's money. -->
      <span v-if="withdrawalPlan.ready" class="cta-headline">
        bis ≈ {{ formatEUR(withdrawalPlan.fixed.safeNeed) }} / Monat
        <span class="cta-detail">
          ≈ {{ formatEUR(withdrawalPlan.fixed.safeNeedReal) }} heutige Kaufkraft ·
          fest, reicht in 9 von 10 Fällen bis Alter {{ withdrawalPlan.endAge }} ·
          dynamisch {{ formatEUR(withdrawalPlan.dynamic.incomeLow).replace(' €', '') }}–{{ formatEUR(withdrawalPlan.dynamic.incomeHigh) }}
          (≈ {{ formatEUR(withdrawalPlan.dynamic.incomeLowReal).replace(' €', '') }}–{{ formatEUR(withdrawalPlan.dynamic.incomeHighReal) }} heute) · netto
        </span>
      </span>
    </div>
    <span class="cta-arrow" aria-hidden="true">→</span>
  </RouterLink>
</template>
