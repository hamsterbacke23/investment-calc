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
const fl = computed(() => plan.value.floor);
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
const range = (lo, hi) => `${formatEUR(lo).replace(' €', '')} – ${formatEUR(hi)}`;

// Colour of a "how likely is something bad" percentage.
const riskTone = (v) => (v <= 10 ? 'tone--good' : v <= 30 ? '' : 'tone--warn');

const holdsToEnd = computed(() => fl.value && fl.value.safeReachAge >= plan.value.endAge);
// The user's minimum vs. the highest one that holds in 9 of 10 markets.
const headroom = computed(() => (fl.value ? fl.value.safeNeedReal - plan.value.need : 0));
</script>

<template>
  <section v-if="plan.ready" class="card results-card" aria-labelledby="results-title">
    <h2 id="results-title" class="results-title">Wie viel kannst du entnehmen?</h2>
    <p class="results-sub">
      {{ formatEUR(plan.depot) }} Startvermögen (≈ {{ formatEUR(plan.depotReal) }} heutige Kaufkraft),
      Minimum {{ formatEUR(plan.need) }} pro Monat in heutigem Geld, von {{ plan.startAge }} bis {{ plan.endAge }}.
    </p>

    <div class="results-grid">
      <!-- Dynamisch mit Minimum -->
      <article class="strategy" :class="{ active: withdrawalMode === 'floor' }">
        <h3 class="strategy-name">Mit Minimum</h3>
        <p class="strategy-desc">
          Zuerst wird das Geld für dein Minimum bis {{ plan.endAge }} zurückgelegt – vorsichtig, für eine schlechte Börse gerechnet.
          Nur was darüber liegt, wird dynamisch entnommen: in guten Jahren mehr, aber nie weniger als dein Minimum.
          Reicht das Depot dafür nicht, bleibt danach nur die Rente.
          <template v-if="plan.hasPension">
            Ab {{ plan.pensionStartAge }} trägt die Rente {{ formatEUR(plan.pensionNetStart) }}
            (≈ {{ formatEUR(plan.pensionNetMonthly) }} heutige Kaufkraft) zum Minimum bei.
          </template>
        </p>
        <p class="strategy-lead">Höchstes Minimum, das in 9 von 10 Fällen bis {{ plan.endAge }} hält</p>
        <p class="strategy-big">
          <MoneyPair
            :nominal="formatEUR(fl.safeNeed)"
            per="/Monat"
            :real="formatEUR(fl.safeNeedReal)"
            :note="headroom >= 0
              ? `dein Minimum von ${formatEUR(plan.need)} liegt ${formatEUR(headroom)} darunter`
              : `dein Minimum von ${formatEUR(plan.need)} liegt ${formatEUR(-headroom)} darüber`"
          />
        </p>

        <dl class="result-list">
          <div class="result-item">
            <dt>Auf dein Konto kommen in 9 von 10 Jahren monatlich</dt>
            <dd><MoneyPair :nominal="range(fl.incomeLow, fl.incomeHigh)" :real="range(fl.incomeLowReal, fl.incomeHighReal)" /></dd>
          </div>
          <div class="result-item">
            <dt>Typisches Monatseinkommen <span class="muted">(Median)</span></dt>
            <dd><MoneyPair :nominal="formatEUR(fl.incomeMedian)" :real="formatEUR(fl.incomeMedianReal)" /></dd>
          </div>
          <div class="result-item">
            <dt>Wahrscheinlichkeit, dass dein Minimum vor Alter {{ plan.endAge }} nicht mehr hält</dt>
            <dd :class="riskTone(fl.emptyPct)">{{ pct(fl.emptyPct) }}</dd>
          </div>
          <div class="result-item">
            <dt>In 9 von 10 Fällen hält dein Minimum mindestens bis</dt>
            <dd :class="{ 'tone--good': holdsToEnd }">Alter {{ fl.safeReachAge }}</dd>
          </div>
          <div class="result-item">
            <dt>Restvermögen mit {{ plan.endAge }} <span class="muted">(Median)</span></dt>
            <dd><MoneyPair :nominal="formatEUR(fl.medianEnd)" :real="formatEUR(fl.medianEndReal)" /></dd>
          </div>
        </dl>
      </article>

      <!-- Dynamisch ohne Minimum -->
      <article class="strategy" :class="{ active: withdrawalMode === 'dynamic' }">
        <h3 class="strategy-name">Ohne Minimum</h3>
        <p class="strategy-desc">
          Rein dynamisch: jedes Jahr ein Anteil des aktuellen Depots (anfangs {{ num(plan.startRatePct.toFixed(1)) }} % pro Jahr),
          so dass es mit {{ plan.endAge }} aufgebraucht ist. Wird nie vorzeitig leer – dafür folgt dein Einkommen ganz der Börse
          und kann in schlechten Jahren unter dein Minimum fallen.
        </p>
        <p class="strategy-lead">Auf dein Konto kommen in 9 von 10 Jahren monatlich zwischen</p>
        <p class="strategy-big">
          <MoneyPair
            :nominal="range(dy.incomeLow, dy.incomeHigh)"
            :real="range(dy.incomeLowReal, dy.incomeHighReal)"
          />
        </p>

        <dl class="result-list">
          <div class="result-item">
            <dt>Typisches Monatseinkommen <span class="muted">(Median)</span></dt>
            <dd><MoneyPair :nominal="formatEUR(dy.incomeMedian)" :real="formatEUR(dy.incomeMedianReal)" /></dd>
          </div>
          <div class="result-item">
            <dt>Wahrscheinlichkeit, in mindestens einem Jahr unter deinem Minimum (≈ {{ formatEUR(plan.need) }} heutige Kaufkraft) zu liegen</dt>
            <dd :class="riskTone(dy.belowNeedPct)">{{ pct(dy.belowNeedPct) }}</dd>
          </div>
          <div class="result-item">
            <dt>Restvermögen mit {{ plan.endAge }} <span class="muted">(Median)</span></dt>
            <dd><MoneyPair :nominal="formatEUR(dy.medianEnd)" :real="formatEUR(dy.medianEndReal)" /></dd>
          </div>
        </dl>

        <p class="strategy-hint">
          Wird bis {{ plan.endAge }} planmäßig aufgebraucht<template v-if="plan.bequestReal > 0"> – bis auf deinen Rest von ≈ {{ formatEUR(plan.bequestReal) }} heutige Kaufkraft</template>.
        </p>
      </article>
    </div>

    <p class="results-note">
      Große Beträge: nominal – was im jeweiligen Jahr tatsächlich auf deinem Konto ankommt, pro Monat und netto nach Steuern<template v-if="plan.hasPension">, inklusive Rente ab {{ plan.pensionStartAge }}</template>.
      Klein darunter: derselbe Betrag in heutiger Kaufkraft ({{ num(inflationRate) }} % Inflation pro Jahr). Das Minimum steigt jedes Jahr mit der Inflation.
      Grundlage: 1.000 simulierte Börsenverläufe mit {{ num(withdrawalReturnRate) }} % Rendite (abzüglich {{ num(etfCostRate) }} % Kosten)
      und {{ num(withdrawalVolatility) }} % Schwankung pro Jahr.
    </p>
  </section>

  <section v-else class="card results-card">
    <h2 class="results-title">Wie viel kannst du entnehmen?</h2>
    <p class="results-sub">Noch kein Startvermögen – lege in der Ansparphase Kapital oder einen Sparplan an.</p>
  </section>
</template>
