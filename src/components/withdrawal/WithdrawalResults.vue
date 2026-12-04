<script setup>
import { computed } from 'vue';
import {
  withdrawalMode,
  withdrawalReturnRate,
  withdrawalVolatility,
  etfCostRate,
} from '../../composables/useInvestmentStore.js';
import { withdrawalPlan } from '../../composables/useWithdrawalPlan.js';
import { formatEUR } from '../../utils/tax.js';

const plan = computed(() => withdrawalPlan.value);
const fx = computed(() => plan.value.fixed);
const dy = computed(() => plan.value.dynamic);

// "9,7 %" — one decimal, but no false precision at the edges.
const pct = (v) => {
  if (v <= 0) return '0 %';
  if (v >= 100) return '100 %';
  if (v < 1) return '< 1 %';
  if (v > 99) return '> 99 %';
  return `${v.toLocaleString('de-DE', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} %`;
};
const num = (v) => String(v).replace('.', ',');

// Colour of a "how likely is something bad" percentage.
const riskTone = (v) => (v <= 10 ? 'tone--good' : v <= 30 ? '' : 'tone--warn');

const reachesEnd = computed(() => fx.value && fx.value.safeReachAge >= plan.value.endAge);
</script>

<template>
  <section v-if="plan.ready" class="card results-card" aria-labelledby="results-title">
    <h2 id="results-title" class="results-title">Wie lange reicht dein Depot?</h2>
    <p class="results-sub">
      {{ formatEUR(plan.depotReal) }} Startvermögen, {{ formatEUR(plan.need) }} Bedarf pro Monat,
      von {{ plan.startAge }} bis {{ plan.endAge }}.
    </p>

    <div class="results-grid">
      <!-- Feste Entnahme -->
      <article class="strategy" :class="{ active: withdrawalMode === 'real' }">
        <h3 class="strategy-name">Feste Entnahme</h3>
        <p class="strategy-desc">
          Du entnimmst jeden Monat deinen Bedarf – jedes Jahr an die Inflation angepasst –, solange das Depot reicht.
          <template v-if="plan.hasPension">Ab {{ plan.pensionStartAge }} trägt die Rente {{ formatEUR(plan.pensionNetMonthly) }} davon.</template>
        </p>
        <p class="strategy-big">{{ formatEUR(plan.need) }}<span class="per">/Monat</span></p>

        <dl class="result-list">
          <div class="result-item">
            <dt>Wahrscheinlichkeit, dass das Depot vor Alter {{ plan.endAge }} leer ist</dt>
            <dd :class="riskTone(fx.emptyPct)">{{ pct(fx.emptyPct) }}</dd>
          </div>
          <div class="result-item">
            <dt>In 9 von 10 Fällen reicht das Depot mindestens bis</dt>
            <dd :class="{ 'tone--good': reachesEnd }">Alter {{ fx.safeReachAge }}</dd>
          </div>
          <div class="result-item">
            <dt>Restvermögen mit {{ plan.endAge }} <span class="muted">(Median – in der Hälfte der Fälle mehr)</span></dt>
            <dd>{{ formatEUR(fx.medianEndReal) }}</dd>
          </div>
        </dl>

        <p class="strategy-hint">
          Damit es in 9 von 10 Fällen bis {{ plan.endAge }} reicht: höchstens
          <strong>{{ formatEUR(fx.safeNeed) }}/Monat</strong>.
        </p>
      </article>

      <!-- Dynamische Entnahme -->
      <article class="strategy" :class="{ active: withdrawalMode === 'dynamic' }">
        <h3 class="strategy-name">Dynamische Entnahme</h3>
        <p class="strategy-desc">
          Du entnimmst jedes Jahr einen festen Anteil deines aktuellen Depots (anfangs
          {{ num(dy.startRatePct.toFixed(1)) }} % pro Jahr). Das Depot wird nie vorzeitig leer – dafür schwankt dein Einkommen mit der Börse.
        </p>
        <p class="strategy-lead">Dein Monatseinkommen liegt in 9 von 10 Jahren zwischen</p>
        <p class="strategy-big">{{ formatEUR(dy.incomeLow).replace(' €', '') }}&thinsp;–&thinsp;{{ formatEUR(dy.incomeHigh) }}</p>

        <dl class="result-list">
          <div class="result-item">
            <dt>Typisches Monatseinkommen <span class="muted">(Median)</span></dt>
            <dd>{{ formatEUR(dy.incomeMedian) }}</dd>
          </div>
          <div class="result-item">
            <dt>Wahrscheinlichkeit, in mindestens einem Jahr unter deinem Bedarf von {{ formatEUR(plan.need) }} zu liegen</dt>
            <dd :class="riskTone(dy.belowNeedPct)">{{ pct(dy.belowNeedPct) }}</dd>
          </div>
          <div class="result-item">
            <dt>Restvermögen mit {{ plan.endAge }} <span class="muted">(Median)</span></dt>
            <dd>{{ formatEUR(dy.medianEndReal) }}</dd>
          </div>
        </dl>

        <p class="strategy-hint">
          Wird bis {{ plan.endAge }} planmäßig aufgebraucht<template v-if="plan.bequestReal > 0"> – bis auf deinen Rest von {{ formatEUR(plan.bequestReal) }}</template>.
        </p>
      </article>
    </div>

    <p class="results-note">
      Alle Beträge pro Monat, netto nach Steuern und in heutiger Kaufkraft<template v-if="plan.hasPension">, inklusive Rente ab {{ plan.pensionStartAge }}</template>.
      Grundlage: 1.000 simulierte Börsenverläufe mit {{ num(withdrawalReturnRate) }} % Rendite (abzüglich {{ num(etfCostRate) }} % Kosten)
      und {{ num(withdrawalVolatility) }} % Schwankung pro Jahr. Leeres Depot heißt: danach bleibt nur die Rente.
    </p>
  </section>

  <section v-else class="card results-card">
    <h2 class="results-title">Wie lange reicht dein Depot?</h2>
    <p class="results-sub">Noch kein Startvermögen – lege in der Ansparphase Kapital oder einen Sparplan an.</p>
  </section>
</template>
