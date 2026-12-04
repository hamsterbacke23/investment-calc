<script setup>
import { computed } from 'vue';
import {
  monthlyNeed,
  bequest,
  withdrawalPlanYears,
  withdrawalReturnRate,
  pensionMonthly,
  pensionStartAge,
  withdrawalStartAge,
  pensionHasChildren,
  bridgeIncome,
  withdrawalVolatility,
  etfCostRate,
  durationYears,
  withdrawalMode,
} from '../../composables/useInvestmentStore.js';
import { withdrawalPlan } from '../../composables/useWithdrawalPlan.js';
import { formatEUR } from '../../utils/tax.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// "Geld soll reichen bis Alter …" is what people think in; the store keeps the
// number of years. Changing the start age keeps the planning age where it was.
const planAge = computed(() => withdrawalStartAge.value + withdrawalPlanYears.value - 1);

function setPlanAge(e) {
  const v = Number(e.target.value);
  if (Number.isFinite(v) && e.target.value !== '') {
    withdrawalPlanYears.value = clamp(Math.round(v) - withdrawalStartAge.value + 1, 1, 80);
  }
  e.target.value = planAge.value;
}

function setStartAge(e) {
  const v = Number(e.target.value);
  if (Number.isFinite(v) && e.target.value !== '') {
    const keep = planAge.value;
    withdrawalStartAge.value = clamp(Math.round(v), 30, 90);
    withdrawalPlanYears.value = clamp(keep - withdrawalStartAge.value + 1, 1, 80);
  }
  e.target.value = withdrawalStartAge.value;
}

function setPensionAge(e) {
  const v = Number(e.target.value);
  if (Number.isFinite(v) && e.target.value !== '') pensionStartAge.value = clamp(Math.round(v), 50, 80);
  e.target.value = pensionStartAge.value;
}

const plan = computed(() => withdrawalPlan.value);
const hasPension = computed(() => Number(pensionMonthly.value) > 0);
const pensionGap = computed(() => pensionStartAge.value - withdrawalStartAge.value);
// Switch on = 'floor' (minimum secured first), off = purely dynamic.
const minOn = computed({
  get: () => withdrawalMode.value !== 'dynamic',
  set: (v) => { withdrawalMode.value = v ? 'floor' : 'dynamic'; },
});
const pct = (v, d = 1) => Number(v).toFixed(d).replace('.', ',');
</script>

<template>
  <section class="card">
    <h3>Deine Situation</h3>

    <div class="setting-group">
      <label class="switch-row">
        <span class="switch-text">
          <span class="setting-label-text">Minimum absichern</span>
          <span class="setting-help">{{ minOn ? 'Darunter soll dein Einkommen nie fallen.' : 'Aus: Einkommen schwankt frei mit der Börse.' }}</span>
        </span>
        <input type="checkbox" role="switch" class="switch" v-model="minOn" aria-label="Minimum absichern" />
      </label>
      <template v-if="minOn">
        <div class="setting-row">
          <input id="need-input" type="number" v-model.number="monthlyNeed" min="0" step="50" inputmode="numeric" aria-label="Monatliches Minimum" />
          <span class="setting-value">€/Monat</span>
        </div>
        <input type="range" v-model.number="monthlyNeed" min="0" max="6000" step="50" aria-label="Monatliches Minimum" />
        <span class="setting-help">Netto, in heutigem Geld, inklusive Rente. Inflation rechnet der Rechner selbst ein.</span>
      </template>
    </div>

    <div class="setting-group">
      <span class="setting-label-text">Zeitraum</span>
      <div class="setting-row pension-ages">
        <label class="age-input">
          <span class="age-label">Entnahme ab</span>
          <input type="number" :value="withdrawalStartAge" min="30" max="90" step="1" inputmode="numeric" @change="setStartAge" />
          <span class="age-suffix">Jahre</span>
        </label>
        <label class="age-input">
          <span class="age-label">Reichen bis</span>
          <input type="number" :value="planAge" :min="withdrawalStartAge" :max="withdrawalStartAge + 79" step="1" inputmode="numeric" @change="setPlanAge" />
          <span class="age-suffix">Jahre</span>
        </label>
      </div>
      <span class="setting-help">
        Die Entnahme startet nach {{ durationYears }} Jahren Ansparen. Bis zu diesem Alter soll das Geld reichen – lieber großzügig wählen.
      </span>
    </div>

    <div class="setting-group setting-group--pension">
      <label class="setting-label-text" for="pension-input">Gesetzliche Rente <span class="muted">(optional)</span></label>
      <div class="setting-row">
        <input id="pension-input" type="number" v-model.number="pensionMonthly" min="0" max="10000" step="50" inputmode="numeric" />
        <span class="setting-value">€/Monat</span>
      </div>
      <span class="setting-help">
        Brutto laut Renteninformation, in heutigem Geld.
        <template v-if="hasPension && plan.ready">
          Netto nach KV/PV und Steuer bei Rentenbeginn ≈ <strong>{{ formatEUR(plan.pensionNetStart) }}</strong>
          (≈ {{ formatEUR(plan.pensionNetMonthly) }} heutige Kaufkraft).
        </template>
      </span>

      <template v-if="hasPension">
        <div class="setting-row pension-ages">
          <label class="age-input">
            <span class="age-label">Rentenbeginn</span>
            <input type="number" :value="pensionStartAge" min="50" max="80" step="1" inputmode="numeric" @change="setPensionAge" />
            <span class="age-suffix">Jahre</span>
          </label>
        </div>
        <label class="setting-label setting-label--inline">
          <input type="checkbox" v-model="pensionHasChildren" />
          <span>Ich habe (mind. ein) Kind</span>
          <span class="setting-hint">– sonst höherer Pflege-Beitrag</span>
        </label>
      </template>
    </div>

    <div class="setting-group">
      <label class="setting-label-text" for="wrr-input">Erwartete Rendite <span class="muted">(pro Jahr, vor Kosten)</span></label>
      <div class="setting-row">
        <input id="wrr-input" type="number" v-model.number="withdrawalReturnRate" min="0" max="15" step="0.1" />
        <span class="setting-value">{{ pct(withdrawalReturnRate) }} %</span>
      </div>
      <input type="range" v-model.number="withdrawalReturnRate" min="0" max="15" step="0.1" aria-label="Erwartete Rendite" />
      <span class="setting-help">Reiner Aktien-ETF langfristig ≈ 6–7 %. Mit Anleihen- oder Tagesgeld-Anteil niedriger ansetzen.</span>
    </div>

    <details class="advanced">
      <summary>
        <span>Erweiterte Einstellungen</span>
        <span class="advanced-chevron" aria-hidden="true">›</span>
      </summary>
      <div class="advanced-body">
        <p class="advanced-intro">
          Sinnvolle Voreinstellungen – nur anfassen, wenn du es genauer willst.
        </p>

        <div class="setting-group">
          <label class="setting-label-text">Schwankung (Volatilität)</label>
          <div class="setting-row">
            <input type="number" v-model.number="withdrawalVolatility" min="0" max="40" step="0.5" aria-label="Schwankung in Prozent" />
            <span class="setting-value">{{ pct(withdrawalVolatility) }} %</span>
          </div>
          <input type="range" v-model.number="withdrawalVolatility" min="0" max="40" step="0.5" aria-label="Schwankung" />
          <span class="setting-help">
            Wie stark der Markt pro Jahr schwankt (Standardabweichung). Aktien-ETF ≈ 15 %.
          </span>
        </div>

        <div class="setting-group">
          <label class="setting-label-text">Produktkosten (TER)</label>
          <div class="setting-row">
            <input type="number" v-model.number="etfCostRate" min="0" max="3" step="0.05" aria-label="Produktkosten in Prozent" />
            <span class="setting-value">{{ pct(etfCostRate, 2) }} %</span>
          </div>
          <input type="range" v-model.number="etfCostRate" min="0" max="3" step="0.05" aria-label="Produktkosten" />
          <span class="setting-help">
            Jährliche ETF-Kosten – werden von der Rendite abgezogen. Breiter Welt-ETF ≈ 0,2 %.
          </span>
        </div>

        <div class="setting-group">
          <label class="setting-label-text">Rest am Ende</label>
          <div class="setting-row">
            <input
              type="number"
              v-model.number="bequest"
              min="0"
              step="5000"
              aria-label="Rest am Ende / Erbe in heutiger Kaufkraft"
            />
            <span class="setting-value">€</span>
          </div>
          <span class="setting-help">
            In heutigem Geld, z. B. als Erbe. Entnommen wird nur das Vermögen darüber.
          </span>
        </div>

        <label
          v-if="!minOn && hasPension && pensionGap > 0"
          class="setting-label setting-label--inline"
        >
          <input type="checkbox" v-model="bridgeIncome" />
          <span>Einkommen über Rentenbeginn glätten</span>
          <span class="setting-hint">– Depot zahlt die Rente bis {{ pensionStartAge }} vor</span>
        </label>
      </div>
    </details>
  </section>
</template>
