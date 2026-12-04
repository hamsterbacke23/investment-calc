<script setup>
import { ref, computed, watch } from 'vue';
import { withdrawalMode } from '../../composables/useInvestmentStore.js';
import { withdrawalPlan } from '../../composables/useWithdrawalPlan.js';
import { formatEUR } from '../../utils/tax.js';

// "Wie viel entnehme ich dieses Jahr?" — the rule behind the simulation, as a
// calculator for the real depot value plus the percentage table per age.
const plan = computed(() => withdrawalPlan.value);
const withMin = computed(() => withdrawalMode.value !== 'dynamic');
const rule = computed(() => (withMin.value ? plan.value.floor : plan.value.dynamic)?.rule ?? []);

const age = ref(null);
const depot = ref(null);
const row = computed(() => rule.value.find((r) => r.age === age.value) ?? rule.value[0]);
// Default the inputs to the plan's start / typical depot whenever the plan moves.
watch(
  () => [plan.value.startAge, plan.value.endAge],
  () => { age.value = plan.value.startAge; },
  { immediate: true },
);
watch(row, (r, old) => { if (r && (!old || depot.value == null || r.age !== old.age)) depot.value = r.depotTypical; }, { immediate: true });

const pct = (v) => v.toFixed(1).replace('.', ',') + ' %';
const calc = computed(() => {
  const r = row.value;
  if (!r) return null;
  const d = Math.max(0, Number(depot.value) || 0);
  const free = Math.max(0, d - r.keep - r.reserve);
  const market = Math.round((free * r.ratePct) / 100 / 12);
  const min = withMin.value ? r.minMonthly : 0;
  // Tax on the dynamic part, estimated with the first year's effective rate.
  const share = (withMin.value ? plan.value.floor : plan.value.dynamic).first.taxShare;
  const tax = Math.round((market + r.bridgeMonthly) * share);
  const gross = min + market + r.bridgeMonthly;
  return { free, market, min, tax, gross, bridge: r.bridgeMonthly, total: gross - tax, underReserve: withMin.value && d < r.reserve + r.keep };
});
</script>

<template>
  <section v-if="plan.ready && row" class="card rule-card" aria-labelledby="rule-title">
    <h2 id="rule-title" class="results-eyebrow">Jedes Jahr neu rechnen</h2>

    <div class="rule-calc">
      <label class="rule-field">
        <span>Alter</span>
        <select v-model.number="age">
          <option v-for="r in rule" :key="r.age" :value="r.age">{{ r.age }}</option>
        </select>
      </label>
      <label class="rule-field">
        <span>Depotwert</span>
        <input v-model.number="depot" type="number" min="0" step="1000" inputmode="numeric" />
      </label>
    </div>

    <p class="rule-answer">
      <span class="rule-answer-num">{{ formatEUR(calc.gross) }}</span> / Monat verkaufen
      <span class="rule-answer-sub">
        <template v-if="withMin">{{ formatEUR(calc.min) }} Minimum + </template>{{ pct(row.ratePct) }} von {{ formatEUR(calc.free) }}<template v-if="calc.tax > 0"> · ≈ {{ formatEUR(calc.total) }} netto</template>
      </span>
    </p>
    <p v-if="calc.underReserve" class="rule-warn">Depot unter der Reserve – nur das Minimum nehmen.</p>

    <details class="more">
      <summary>Regel &amp; Tabelle</summary>
      <ol class="rule-steps">
        <li>Einmal im Jahr den Depotwert ablesen.</li>
        <li v-if="withMin">Reserve fürs Minimum abziehen.</li>
        <li>Prozentsatz fürs Alter davon nehmen, durch 12 teilen<template v-if="withMin">, Minimum dazu</template>.</li>
        <li>12 Monate so entnehmen, dann neu rechnen.</li>
      </ol>
      <div class="rule-table-scroll">
        <table class="rule-table">
          <thead>
            <tr>
              <th scope="col">Alter</th>
              <th scope="col">Prozent</th>
              <th v-if="withMin" scope="col">Reserve</th>
              <th v-if="withMin" scope="col">Minimum</th>
              <th scope="col" class="col-typ">Depot <span class="muted">(typisch)</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rule" :key="r.age" :class="{ current: r.age === row.age }" @click="age = r.age">
              <td>{{ r.age }}</td>
              <td>{{ pct(r.ratePct) }}</td>
              <td v-if="withMin">{{ formatEUR(r.reserve) }}</td>
              <td v-if="withMin">{{ formatEUR(r.minMonthly) }}</td>
              <td class="col-typ">{{ formatEUR(r.depotTypical) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="results-note">Beträge mit angenommener Inflation hochgerechnet; Steuer zieht die Bank ab.</p>
    </details>
  </section>
</template>
