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
const f = computed(() => r.value.first);

const num = (v, d) => (d == null ? String(v) : Number(v).toFixed(d)).replace('.', ',');
const range = (lo, hi) => `${formatEUR(lo).replace(' €', '')} – ${formatEUR(hi)}`;
// Chance the minimum holds to the end, rounded so it never claims false certainty.
const holdsPct = computed(() => {
  const v = 100 - r.value.emptyPct;
  if (v >= 99.5) return '> 99 %';
  if (v < 1) return '< 1 %';
  return `${Math.round(v)} %`;
});
const minSafe = computed(() => withMin.value && r.value.emptyPct <= 10);
const toggleMin = () => { withdrawalMode.value = withMin.value ? 'dynamic' : 'floor'; };
</script>

<template>
  <section v-if="plan.ready" class="card results-card" aria-labelledby="results-title">
    <h2 id="results-title" class="results-title">Wie viel kannst du entnehmen?</h2>
    <p class="results-sub">
      Von {{ plan.startAge }} bis {{ plan.endAge }} aus {{ formatEUR(plan.depot) }} Depot
      <span class="muted">(≈ {{ formatEUR(plan.depotReal) }} heutige Kaufkraft)</span>.
    </p>

    <p class="strategy-lead">Im ersten Jahr (mit {{ plan.startAge }}) monatlich, netto</p>
    <p class="strategy-big results-hero">
      <MoneyPair :nominal="formatEUR(f.total)" :real="formatEUR(f.totalReal)" />
    </p>

    <!-- How the first year's amount is made up. -->
    <dl class="calc" aria-label="So entsteht der Betrag">
      <div v-if="withMin" class="calc-row">
        <dt>
          Dein Minimum
          <span class="calc-hint">{{ formatEUR(plan.need) }} von heute, plus Inflation – fest</span>
        </dt>
        <dd>{{ formatEUR(f.min) }}</dd>
      </div>
      <div class="calc-row">
        <dt>
          <template v-if="withMin">+ Börsenanteil</template><template v-else>Entnahme aus dem Depot</template>
          <span class="calc-hint">
            {{ num(f.ratePct, 1) }} % von {{ formatEUR(f.free) }}
            <template v-if="withMin">freiem Depot – {{ formatEUR(f.reserve) }} bleiben fürs Minimum reserviert</template>
            <template v-else>Depot</template>
          </span>
        </dt>
        <dd>{{ formatEUR(f.market) }}</dd>
      </div>
      <div v-if="f.marketTax > 0" class="calc-row">
        <dt>− Steuer <span class="calc-hint">behält die Bank ein</span></dt>
        <dd>− {{ formatEUR(f.marketTax) }}</dd>
      </div>
      <div v-if="f.pension > 0" class="calc-row">
        <dt>+ Rente <span class="calc-hint">netto</span></dt>
        <dd>{{ formatEUR(f.pension) }}</dd>
      </div>
      <div class="calc-row calc-total">
        <dt>= Auf dein Konto <span class="calc-hint">netto</span></dt>
        <dd>{{ formatEUR(f.total) }}</dd>
      </div>
    </dl>

    <p class="calc-after">
      <strong>Und danach?</strong>{{ ' ' }}
      <template v-if="withMin">Das Minimum steigt jedes Jahr mit der Inflation.</template>
      Der {{ withMin ? 'Börsenanteil' : 'Betrag' }} wird jedes Jahr neu berechnet: Steigt die Börse, bekommst du mehr,
      fällt sie, weniger. Der Prozentsatz wächst mit dem Alter, damit das Geld genau bis {{ plan.endAge }} reicht.<template v-if="plan.hasPension && plan.pensionStartAge > plan.startAge">
      Ab {{ plan.pensionStartAge }} kommt deine Rente dazu (≈ {{ formatEUR(plan.pensionNetStart) }} netto).</template>
    </p>

    <dl class="results-stats">
      <div class="result-item">
        <dt>Spätere Jahre <span class="muted">(9 von 10)</span></dt>
        <dd><MoneyPair :nominal="range(r.incomeLow, r.incomeHigh)" :real="range(r.incomeLowReal, r.incomeHighReal)" /></dd>
      </div>
      <div class="result-item">
        <dt>Typisch <span class="muted">(alle Jahre)</span></dt>
        <dd><MoneyPair :nominal="formatEUR(r.incomeMedian)" :real="formatEUR(r.incomeMedianReal)" /></dd>
      </div>
      <div v-if="plan.bequestReal > 0" class="result-item">
        <dt>Rest mit {{ plan.endAge }} <span class="muted">(typisch)</span></dt>
        <dd><MoneyPair :nominal="formatEUR(r.medianEnd)" :real="formatEUR(r.medianEndReal)" /></dd>
      </div>
    </dl>

    <!-- Minimum on: does it hold, and what would be safe? Toggle lives here too. -->
    <div class="results-verdict" :class="withMin ? (minSafe ? 'verdict--good' : 'verdict--warn') : ''">
      <p v-if="withMin">
        Dein Minimum hält mit <strong>{{ holdsPct }}</strong> Wahrscheinlichkeit bis {{ plan.endAge }}<template v-if="!minSafe">
        – in 9 von 10 Fällen nur bis {{ r.safeReachAge }}</template>.
        Sicher (9 von 10 Fällen) wären bis <strong>{{ formatEUR(r.safeNeedReal) }}</strong> (heutiges Geld).
      </p>
      <p v-else>
        Ohne Minimum wird das Depot nie vorzeitig leer – dafür folgt dein ganzes Einkommen der Börse.
      </p>
      <button type="button" class="verdict-toggle" @click="toggleMin">
        {{ withMin ? 'Minimum ausschalten' : 'Minimum absichern' }}
      </button>
    </div>

    <p class="results-note">
      Groß: Betrag in dem Jahr. Klein: heutige Kaufkraft ({{ num(inflationRate) }} % Inflation).
      1.000 simulierte Börsenverläufe, {{ num(withdrawalReturnRate) }} % Rendite, {{ num(etfCostRate) }} % Kosten,
      {{ num(withdrawalVolatility) }} % Schwankung.
    </p>
  </section>

  <section v-else class="card results-card">
    <h2 class="results-title">Wie viel kannst du entnehmen?</h2>
    <p class="results-sub">Noch kein Startvermögen – lege in der Ansparphase Kapital oder einen Sparplan an.</p>
  </section>
</template>
