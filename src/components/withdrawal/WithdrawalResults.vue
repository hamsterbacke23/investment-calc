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
    <h2 id="results-title" class="results-eyebrow">Monatlich entnehmen ab {{ plan.startAge }}</h2>
    <p class="strategy-big results-hero">
      <MoneyPair :nominal="formatEUR(f.total)" :real="formatEUR(f.totalReal)" />
    </p>

    <dl class="results-stats">
      <div class="result-item">
        <dt>Später, je nach Börse</dt>
        <dd><MoneyPair :nominal="range(r.incomeLow, r.incomeHigh)" :real="range(r.incomeLowReal, r.incomeHighReal)" /></dd>
      </div>
      <div class="result-item">
        <dt>Typisch</dt>
        <dd><MoneyPair :nominal="formatEUR(r.incomeMedian)" :real="formatEUR(r.incomeMedianReal)" /></dd>
      </div>
      <div v-if="plan.bequestReal > 0" class="result-item">
        <dt>Rest mit {{ plan.endAge }}</dt>
        <dd><MoneyPair :nominal="formatEUR(r.medianEnd)" :real="formatEUR(r.medianEndReal)" /></dd>
      </div>
    </dl>

    <p class="results-status" :class="withMin ? (minSafe ? 'verdict--good' : 'verdict--warn') : ''">
      <span>
        <template v-if="withMin">
          <span aria-hidden="true">{{ minSafe ? '✓' : '!' }}</span>
          Minimum {{ formatEUR(plan.need) }} hält bis {{ plan.endAge }} ({{ holdsPct }})<template v-if="!minSafe">
          – sicher bis {{ formatEUR(r.safeNeedReal) }}</template>
        </template>
        <template v-else>Ohne Minimum – Einkommen folgt ganz der Börse</template>
      </span>
      <button type="button" class="status-toggle" @click="toggleMin">
        {{ withMin ? 'Minimum aus' : 'Minimum absichern' }}
      </button>
    </p>

    <details class="more">
      <summary>So setzt sich das zusammen</summary>
      <dl class="calc">
        <div v-if="withMin" class="calc-row">
          <dt>Minimum <span class="calc-hint">{{ formatEUR(plan.need) }} von heute + Inflation</span></dt>
          <dd>{{ formatEUR(f.min) }}</dd>
        </div>
        <div class="calc-row">
          <dt>
            {{ withMin ? '+ Börsenanteil' : 'Aus dem Depot' }}
            <span class="calc-hint">{{ num(f.ratePct, 1) }} % von {{ formatEUR(f.free) }}<template v-if="withMin"> (Depot ohne {{ formatEUR(f.reserve) }} Reserve)</template></span>
          </dt>
          <dd>{{ formatEUR(f.market) }}</dd>
        </div>
        <div v-if="f.marketTax > 0" class="calc-row">
          <dt>− Steuer</dt>
          <dd>− {{ formatEUR(f.marketTax) }}</dd>
        </div>
        <div v-if="f.pension > 0" class="calc-row">
          <dt>+ Rente</dt>
          <dd>{{ formatEUR(f.pension) }}</dd>
        </div>
        <div class="calc-row calc-total">
          <dt>= Netto</dt>
          <dd>{{ formatEUR(f.total) }}</dd>
        </div>
      </dl>
      <p class="more-text">
        Jedes Jahr neu berechnet: Börse rauf → mehr, Börse runter → weniger. Der Prozentsatz steigt mit dem Alter,
        bis {{ plan.endAge }} ist das Depot aufgebraucht.<template v-if="withMin"> Das Minimum wächst mit der Inflation;
        sicher (9 von 10 Fällen) wären bis {{ formatEUR(r.safeNeedReal) }}.</template><template v-if="plan.hasPension && plan.pensionStartAge > plan.startAge">
        Ab {{ plan.pensionStartAge }} kommt die Rente dazu (≈ {{ formatEUR(plan.pensionNetStart) }} netto).</template>
      </p>
      <p class="results-note">
        Klein: heutige Kaufkraft ({{ num(inflationRate) }} % Inflation). 1.000 Börsenverläufe,
        {{ num(withdrawalReturnRate) }} % Rendite, {{ num(etfCostRate) }} % Kosten, {{ num(withdrawalVolatility) }} % Schwankung.
      </p>
    </details>
  </section>

  <section v-else class="card results-card">
    <h2 class="results-eyebrow">Monatlich entnehmen</h2>
    <p class="results-sub">Noch kein Startvermögen – lege in der Ansparphase Kapital oder einen Sparplan an.</p>
  </section>
</template>
