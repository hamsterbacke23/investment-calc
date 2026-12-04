<script setup>
import { computed } from 'vue';
import {
  withdrawalMode,
  withdrawalReturnRate,
  withdrawalVolatility,
  etfCostRate,
  inflationRate,
} from '../../composables/useInvestmentStore.js';
import { withdrawalPlan } from '../../composables/useWithdrawalPlan.js';
import { formatEUR } from '../../utils/tax.js';
import MoneyPair from '../MoneyPair.vue';

const plan = computed(() => withdrawalPlan.value);
const withMin = computed(() => withdrawalMode.value !== 'dynamic');
const r = computed(() => (withMin.value ? plan.value.floor : plan.value.dynamic));

const num = (v) => String(v).replace('.', ',');
const range = (lo, hi) => `${formatEUR(lo).replace(' €', '')} – ${formatEUR(hi)}`;
// Chance the minimum holds to the end, rounded so it never claims false certainty.
const holdsPct = computed(() => {
  const v = 100 - r.value.emptyPct;
  if (v >= 99.5) return '> 99 %';
  if (v < 1) return '< 1 %';
  return `${Math.round(v)} %`;
});
const minSafe = computed(() => withMin.value && r.value.emptyPct <= 10);
</script>

<template>
  <section v-if="plan.ready" class="card results-card" aria-labelledby="results-title">
    <h2 id="results-title" class="results-title">Dein Einkommen im Ruhestand</h2>
    <p class="results-sub">
      Von {{ plan.startAge }} bis {{ plan.endAge }} aus {{ formatEUR(plan.depot) }} Depot
      <span class="muted">(≈ {{ formatEUR(plan.depotReal) }} heutige Kaufkraft)</span>
      <template v-if="plan.hasPension"> plus Rente ab {{ plan.pensionStartAge }}</template>.
    </p>

    <p class="strategy-lead">Auf dein Konto kommen in 9 von 10 Jahren monatlich</p>
    <p class="strategy-big results-hero">
      <MoneyPair :nominal="range(r.incomeLow, r.incomeHigh)" :real="range(r.incomeLowReal, r.incomeHighReal)" />
    </p>

    <dl class="results-stats">
      <div class="result-item">
        <dt>Typisch <span class="muted">(Median)</span></dt>
        <dd><MoneyPair :nominal="formatEUR(r.incomeMedian)" :real="formatEUR(r.incomeMedianReal)" /></dd>
      </div>
      <div class="result-item">
        <dt>Rest mit {{ plan.endAge }} <span class="muted">(Median)</span></dt>
        <dd><MoneyPair :nominal="formatEUR(r.medianEnd)" :real="formatEUR(r.medianEndReal)" /></dd>
      </div>
    </dl>

    <!-- Minimum on: does it hold, and what would be safe? -->
    <p v-if="withMin" class="results-verdict" :class="minSafe ? 'verdict--good' : 'verdict--warn'">
      Dein Minimum von {{ formatEUR(plan.need) }} (heutige Kaufkraft) hält mit
      <strong>{{ holdsPct }}</strong> Wahrscheinlichkeit bis {{ plan.endAge }}<template v-if="!minSafe">
      – in 9 von 10 Fällen nur bis {{ r.safeReachAge }}</template>.
      Sicher (9 von 10 Fällen) wären bis <strong>{{ formatEUR(r.safeNeedReal) }}</strong>.
    </p>
    <p v-else class="results-verdict">
      Ohne Minimum wird das Depot nie vorzeitig leer – dafür folgt dein Einkommen ganz der Börse.
    </p>

    <p class="results-note">
      Groß: was tatsächlich auf deinem Konto ankommt (netto, pro Monat). Klein: in heutiger Kaufkraft
      ({{ num(inflationRate) }} % Inflation). <template v-if="withMin">Das Geld für dein Minimum wird zuerst zurückgelegt, nur der Rest
      wird je nach Börse entnommen.</template><template v-else>Jedes Jahr wird ein Anteil des Depots entnommen (anfangs {{ num(plan.startRatePct.toFixed(1)) }} %),
      sodass es mit {{ plan.endAge }} aufgebraucht ist.</template>
      1.000 simulierte Börsenverläufe, {{ num(withdrawalReturnRate) }} % Rendite, {{ num(etfCostRate) }} % Kosten, {{ num(withdrawalVolatility) }} % Schwankung.
    </p>
  </section>

  <section v-else class="card results-card">
    <h2 class="results-title">Dein Einkommen im Ruhestand</h2>
    <p class="results-sub">Noch kein Startvermögen – lege in der Ansparphase Kapital oder einen Sparplan an.</p>
  </section>
</template>
