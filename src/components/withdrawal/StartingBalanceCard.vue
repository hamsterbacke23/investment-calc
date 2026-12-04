<script setup>
import { finalBalance, finalBalanceReal } from '../../composables/useGrowthCalculations.js';
import { durationYears } from '../../composables/useInvestmentStore.js';
import { formatEUR } from '../../utils/tax.js';
import MoneyPair from '../MoneyPair.vue';
</script>

<template>
  <section class="card">
    <h3>Startvermögen</h3>
    <div class="balance-display">
      <h2 class="balance-value">
        <MoneyPair :nominal="formatEUR(finalBalance)" :real="formatEUR(finalBalanceReal)" />
      </h2>
      <span class="balance-note">aus der Ansparphase · in {{ durationYears }} Jahren</span>
    </div>
  </section>
</template>
