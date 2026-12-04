<script setup>
import { ref } from 'vue';
import { Link, Share2 } from 'lucide-vue-next';
import { encodeState, initialCapital, durationYears } from '../composables/useInvestmentStore.js';
import { finalBalance } from '../composables/useGrowthCalculations.js';
import { formatEUR } from '../utils/tax.js';
import ScenarioManager from './ScenarioManager.vue';

// 'idle' | 'copied' | 'failed'
const status = ref('idle');
let resetTimer;
function flash(next) {
  status.value = next;
  clearTimeout(resetTimer);
  resetTimer = setTimeout(() => (status.value = 'idle'), 2000);
}

function buildShareUrl() {
  const hash = window.location.hash.split('?')[0] || '#/growth';
  return `${window.location.origin}${window.location.pathname}${hash}?s=${encodeState()}`;
}

// Prefer the native share sheet on phones/tablets (WhatsApp, Signal, Mail …).
// Desktop browsers that also expose navigator.share (Safari, Edge) keep the
// simpler copy-to-clipboard behaviour.
const canNativeShare =
  typeof navigator !== 'undefined' &&
  typeof navigator.share === 'function' &&
  typeof window !== 'undefined' &&
  window.matchMedia?.('(pointer: coarse)').matches;

async function copyToClipboard(url) {
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    // Older iOS / non-secure contexts: fall back to a hidden textarea.
    const ta = document.createElement('textarea');
    ta.value = url;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, url.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }
}

const share = async () => {
  const url = buildShareUrl();
  if (canNativeShare) {
    const k = Math.round(Number(initialCapital.value) / 1000);
    try {
      await navigator.share({
        title: 'Mein ETF-Plan',
        text: `Mein ETF-Plan: ${k}k Startkapital, ${durationYears.value} Jahre → ≈ ${formatEUR(finalBalance.value)} Endkapital`,
        url,
      });
      return;
    } catch (e) {
      // Share sheet closed by the user → nothing to do. Any other failure → copy instead.
      if (e && e.name === 'AbortError') return;
    }
  }
  flash((await copyToClipboard(url)) ? 'copied' : 'failed');
};
</script>

<template>
  <header class="main-header">
    <div>
      <h1>ETF-Rechner</h1>
      <p>Plane deinen langfristigen Vermögensaufbau</p>
    </div>
    <div class="header-actions">
      <ScenarioManager />
      <button @click="share" class="btn-secondary" :class="{ copied: status === 'copied' }">
        <Share2 v-if="canNativeShare" size="18" /><Link v-else size="18" />{{
          status === 'copied' ? 'Link kopiert!' : status === 'failed' ? 'Kopieren fehlgeschlagen' : 'Teilen'
        }}
      </button>
    </div>
  </header>
</template>
