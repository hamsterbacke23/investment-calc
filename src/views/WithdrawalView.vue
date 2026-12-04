<script setup>
import { ref, computed } from 'vue';
import StartingBalanceCard from '../components/withdrawal/StartingBalanceCard.vue';
import WithdrawalSettingsCard from '../components/withdrawal/WithdrawalSettingsCard.vue';
import WithdrawalResults from '../components/withdrawal/WithdrawalResults.vue';
import FanChart from '../components/FanChart.vue';
import { withdrawalPlan } from '../composables/useWithdrawalPlan.js';
import { withdrawalMode } from '../composables/useInvestmentStore.js';
import { sidebarInert } from '../composables/useSettingsPanel.js';

// 'income' = monthly net income; 'wealth' = depot value. Both in today's money.
const chartMode = ref('income');
const plan = computed(() => withdrawalPlan.value);
const strategy = computed(() => (withdrawalMode.value === 'dynamic' ? plan.value.dynamic : plan.value.floor));
const chartData = computed(() => {
  if (!strategy.value) return [];
  return chartMode.value === 'income' ? strategy.value.incomeBands : strategy.value.wealthBands;
});

const caption = computed(() => {
  const who = withdrawalMode.value === 'dynamic' ? 'Ohne Minimum' : 'Mit Minimum';
  return chartMode.value === 'income'
    ? `${who} · Alter · Monatseinkommen netto, nominal${plan.value.hasPension ? ' (inkl. Rente)' : ''} — Linie: Median, Flächen: Spanne aus 1.000 Börsenverläufen; Tooltip zeigt zusätzlich die heutige Kaufkraft`
    : `${who} · Alter · Depotwert nominal — Linie: Median, Flächen: Spanne aus 1.000 Börsenverläufen; Tooltip zeigt zusätzlich die heutige Kaufkraft`;
});

const ageLabel = (d) => String(d.age);
</script>

<template>
  <main class="grid-layout">
    <aside id="app-sidebar" class="sidebar" :inert="sidebarInert">
      <StartingBalanceCard />
      <WithdrawalSettingsCard />
    </aside>

    <div class="dashboard">
      <WithdrawalResults />

      <template v-if="plan.ready">
        <div class="chart-head" role="group" aria-label="Diagramm-Ansicht">
          <div class="segmented segmented--compact">
            <button
              type="button"
              class="segmented-btn"
              :class="{ active: withdrawalMode === 'floor' }"
              :aria-pressed="withdrawalMode === 'floor'"
              @click="withdrawalMode = 'floor'"
            >
              Mit Minimum
            </button>
            <button
              type="button"
              class="segmented-btn"
              :class="{ active: withdrawalMode === 'dynamic' }"
              :aria-pressed="withdrawalMode === 'dynamic'"
              @click="withdrawalMode = 'dynamic'"
            >
              Ohne Minimum
            </button>
          </div>
          <div class="segmented segmented--compact">
            <button
              type="button"
              class="segmented-btn"
              :class="{ active: chartMode === 'income' }"
              :aria-pressed="chartMode === 'income'"
              @click="chartMode = 'income'"
            >
              Einkommen
            </button>
            <button
              type="button"
              class="segmented-btn"
              :class="{ active: chartMode === 'wealth' }"
              :aria-pressed="chartMode === 'wealth'"
              @click="chartMode = 'wealth'"
            >
              Vermögen
            </button>
          </div>
        </div>

        <FanChart
          :data="chartData"
          :variant="chartMode"
          :x-label-fn="ageLabel"
          ref-label="Minimum (mit Inflation)"
          :caption="caption"
        />
      </template>

      <RouterLink to="/growth" class="back-link">
        <span class="back-arrow" aria-hidden="true">←</span>
        Zurück zur Ansparphase
      </RouterLink>
    </div>
  </main>
</template>
