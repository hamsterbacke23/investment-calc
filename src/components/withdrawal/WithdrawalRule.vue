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
    <h2 id="rule-title" class="results-title">So entnimmst du jedes Jahr</h2>
    <ol class="rule-steps">
      <li>Einmal im Jahr (z. B. im Januar) den <strong>Depotwert</strong> ablesen.</li>
      <li v-if="withMin">Davon die <strong>Reserve fürs Minimum</strong> abziehen (Tabelle unten).</li>
      <li>{{ withMin ? 'Vom Rest' : 'Davon' }} den <strong>Prozentsatz für dein Alter</strong> nehmen und durch 12 teilen<template v-if="withMin"> – plus dein Minimum</template>.</li>
      <li>Diesen Betrag die nächsten 12 Monate entnehmen. Nächstes Jahr neu rechnen – so passt sich die Entnahme automatisch an die Börse an.</li>
    </ol>

    <div class="rule-calc">
      <label class="rule-field">
        <span>Dein Alter</span>
        <select v-model.number="age">
          <option v-for="r in rule" :key="r.age" :value="r.age">{{ r.age }}</option>
        </select>
      </label>
      <label class="rule-field">
        <span>Depotwert jetzt</span>
        <input v-model.number="depot" type="number" min="0" step="1000" inputmode="numeric" />
      </label>
    </div>

    <dl class="calc rule-result">
      <div v-if="withMin" class="calc-row">
        <dt>Minimum <span class="calc-hint">netto, mit Inflation, abzüglich Rente</span></dt>
        <dd>{{ formatEUR(calc.min) }}</dd>
      </div>
      <div class="calc-row">
        <dt>
          {{ withMin ? '+ ' : '' }}{{ pct(row.ratePct) }} von {{ formatEUR(calc.free) }} ÷ 12
          <span class="calc-hint">
            <template v-if="withMin">Depot minus {{ formatEUR(row.reserve) }} Reserve</template>
            <template v-else-if="row.keep > 0">Depot minus {{ formatEUR(row.keep) }} Rest fürs Erbe</template>
            <template v-else>dein Depot</template>
          </span>
        </dt>
        <dd>{{ formatEUR(calc.market) }}</dd>
      </div>
      <div v-if="calc.bridge > 0" class="calc-row">
        <dt>+ Überbrückung bis zur Rente</dt>
        <dd>{{ formatEUR(calc.bridge) }}</dd>
      </div>
      <div class="calc-row calc-total">
        <dt>= Pro Monat verkaufen</dt>
        <dd>{{ formatEUR(calc.gross) }}</dd>
      </div>
      <div v-if="calc.tax > 0" class="calc-row calc-net">
        <dt>davon aufs Konto <span class="calc-hint">nach ≈ {{ formatEUR(calc.tax) }} Steuer, die die Bank einbehält</span></dt>
        <dd>≈ {{ formatEUR(calc.total) }}</dd>
      </div>
    </dl>
    <p v-if="calc.underReserve" class="rule-warn">
      Dein Depot liegt unter der Reserve: Nimm nur das Minimum, bis sich die Börse erholt.
    </p>

    <details class="advanced rule-table-wrap">
      <summary>
        <span>Tabelle für alle Jahre</span>
        <span class="advanced-chevron" aria-hidden="true">›</span>
      </summary>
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
      <p class="results-note">
        Reserve und Minimum sind mit der angenommenen Inflation hochgerechnet. Der Prozentsatz steigt mit dem Alter,
        damit das Depot bis {{ plan.endAge }} aufgebraucht wird{{ withMin ? ' – die Reserve deckt das Minimum auch in schwachen Börsenjahren' : '' }}.
      </p>
    </details>
  </section>
</template>
