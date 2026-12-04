import { ref, watch } from 'vue';

const STORAGE_KEY = 'investment_sim_v1';

// URL-safe base64 helpers (handles Unicode via TextEncoder)
function toBase64(str) {
  return btoa(new TextEncoder().encode(str).reduce((s, b) => s + String.fromCharCode(b), ''))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}
function fromBase64(b64) {
  const bytes = atob(b64.replace(/-/g, '+').replace(/_/g, '/')).split('').map(c => c.charCodeAt(0));
  return new TextDecoder().decode(new Uint8Array(bytes));
}

// --- Growth phase state ---
export const initialCapital = ref(30000);
export const durationYears = ref(15);
export const reinvestGains = ref(true);
export const inflationRate = ref(2.5);
// Rendite is given as a BAND [rateMin, rateMax] per phase rather than a single
// figure. `returnScenario` then picks which edge of every band drives the
// projection (and the Endkapital handed to the withdrawal phase):
//   'avg'   → midpoint of the band (default)
//   'worst' → lower edge
//   'best'  → upper edge
// Default 4–10 % brackets realistic long-horizon (15 yr+) net returns of a broad
// global equity ETF: ~7 % midpoint (the historical real ~5 % + ~2.5 % inflation),
// a 4 % floor for a poor stretch and a 10 % ceiling for a strong one.
export const yieldPhases = ref([
  { id: 1, startYear: 1, endYear: 15, rateMin: 4, rateMax: 10, customDuration: false },
]);
export const returnScenario = ref('avg'); // 'avg' | 'worst' | 'best'

// Resolve a phase's band to the single annual rate (%) for a given scenario.
export function scenarioRate(phase, scenario = returnScenario.value) {
  const lo = Math.min(Number(phase.rateMin), Number(phase.rateMax));
  const hi = Math.max(Number(phase.rateMin), Number(phase.rateMax));
  if (scenario === 'worst') return lo;
  if (scenario === 'best') return hi;
  return (lo + hi) / 2;
}
export const transactions = ref([
  { id: 1, name: 'Sparplan', amount: 500, type: 'monthly', startYear: 1, endYear: 15, customDuration: false },
]);

// --- Withdrawal phase state ---
// Monatlicher Bedarf: what you want to live on per month — net, in today's
// purchasing power, INCLUDING the (net) statutory pension once it runs. The fixed
// strategy pays exactly this (inflation-adjusted) until the depot runs dry; the
// dynamic strategy is measured against it.
export const monthlyNeed = ref(500);
export const withdrawalPlanYears = ref(30);
// Ziel-Restkapital am Ende / Erbe (heutige Kaufkraft, €). 0 = im Median vollständig verbrauchen.
export const bequest = ref(0);
export const withdrawalReturnRate = ref(6);
// Which strategy the withdrawal chart shows: 'real' (feste Entnahme — the need,
// inflation-adjusted) | 'dynamic' (VPW — a share of the current depot each year).
// Both are always computed and shown side by side. Legacy 'nominal' (fixed €, falling
// purchasing power) is no longer offered and is read as 'real'.
export const withdrawalMode = ref('real');
const normalizeMode = (m) => (m === 'dynamic' ? 'dynamic' : m === 'real' || m === 'nominal' ? 'real' : null);

// --- Pension (Gesetzliche Rente) ---
// pensionMonthly is given in today's purchasing power (€/Monat, brutto).
export const pensionMonthly = ref(0);
export const pensionStartAge = ref(67);
export const withdrawalStartAge = ref(60);
// Pflegeversicherung surcharge for the childless is higher; drives the KV/PV
// deduction applied to the gross pension.
export const pensionHasChildren = ref(true);
// Income bridge: before the pension starts, the depot pre-pays ~the later net
// pension so total income doesn't jump at Rentenbeginn (early-retirement bridge).
export const bridgeIncome = ref(false);

// --- Monte-Carlo / advanced (sensible defaults, hidden behind "Erweiterte Einstellungen") ---
// Annual volatility (stdev) of the depot return — drives the spread of scenarios.
export const withdrawalVolatility = ref(15);
// DEPRECATED (derzeit ungenutzt): früher der Ziel-Sicherheits-Regler. Feste Modi zielen
// jetzt fest auf den Median des „Rest am Ende", daher kein eigener Regler mehr. Bleibt nur
// für die Rückwärtskompatibilität alter Share-Links / Scenarios im Serialisierungs-Set.
export const targetSuccessRate = ref(50);
// All-in annual product cost (TER + spreads), subtracted from the gross return.
export const etfCostRate = ref(0.2);
// DEPRECATED (derzeit ungenutzt): früher die VPW-Kalkulationsrendite. Sie wird jetzt
// automatisch aus der simulierten Median-Rendite abgeleitet, damit das dynamische
// Einkommen im Median real konstant bleibt. Bleibt nur für alte Share-Links im Set.
export const vpwReturn = ref(4);

// --- State serialization (shared by the share link AND the saved-scenarios store) ---
// Compact snapshot of EVERY setting — keys are short because they ride in URLs.
// Must list the same settings as the watch([...]) in initInvestmentStore so a
// share link / saved scenario restores the plan exactly. applyState() is its
// inverse. There is a round-trip test guarding this; keep all three in sync.
export function serializeState() {
  return {
    ic: initialCapital.value,
    dy: durationYears.value,
    rg: reinvestGains.value ? 1 : 0,
    ir: inflationRate.value,
    mn: monthlyNeed.value,
    wpy: withdrawalPlanYears.value,
    bq: bequest.value,
    wrr: withdrawalReturnRate.value,
    wm: withdrawalMode.value,
    pm: pensionMonthly.value,
    psa: pensionStartAge.value,
    wsa: withdrawalStartAge.value,
    phc: pensionHasChildren.value ? 1 : 0,
    bi: bridgeIncome.value ? 1 : 0,
    vol: withdrawalVolatility.value,
    tsr: targetSuccessRate.value,
    cost: etfCostRate.value,
    vpw: vpwReturn.value,
    rsc: returnScenario.value,
    yp: yieldPhases.value.map(p => ({ s: p.startYear, e: p.endYear, lo: p.rateMin, hi: p.rateMax, cd: p.customDuration ? 1 : 0 })),
    tr: transactions.value.map(tx => ({ n: tx.name, a: tx.amount, tp: tx.type === 'monthly' ? 'm' : 'o', s: tx.startYear, e: tx.endYear, cd: tx.customDuration ? 1 : 0 })),
  };
}

// --- URL state sharing ---
export function encodeState() {
  return toBase64(JSON.stringify(serializeState()));
}

// Coerce a value to a finite number in [lo, hi], else a fallback — so a
// hand-edited/garbage share link can never push NaN or absurd values into the
// projection (NaN comparisons silently zero out phases, NaN amounts poison the
// whole balance). Shared by applyState and the per-array-element fields.
function clampNum(v, lo, hi, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}
const clampYear = (v, fallback) => Math.round(clampNum(v, 1, 120, fallback));

export function applyState(data) {
  if (!data || typeof data !== 'object') return;
  if (data.ic !== undefined) initialCapital.value = clampNum(data.ic, 0, 1e12, 30000);
  if (data.dy !== undefined) durationYears.value = clampYear(data.dy, 15);
  if (data.rg !== undefined) reinvestGains.value = !!data.rg;
  if (data.ir !== undefined) inflationRate.value = clampNum(data.ir, 0, 20, 2.5);
  if (data.mn !== undefined) monthlyNeed.value = clampNum(data.mn, 0, 1e6, 500);
  if (data.wpy !== undefined) withdrawalPlanYears.value = clampNum(data.wpy, 1, 80, 30);
  if (data.bq !== undefined) bequest.value = clampNum(data.bq, 0, 1e9, 0);
  if (data.wrr !== undefined) withdrawalReturnRate.value = clampNum(data.wrr, 0, 20, 6);
  if (normalizeMode(data.wm)) withdrawalMode.value = normalizeMode(data.wm);
  if (data.pm !== undefined) pensionMonthly.value = clampNum(data.pm, 0, 1e7, 0);
  if (data.psa !== undefined) pensionStartAge.value = clampNum(data.psa, 50, 80, 67);
  if (data.wsa !== undefined) withdrawalStartAge.value = clampNum(data.wsa, 30, 90, 60);
  if (data.phc !== undefined) pensionHasChildren.value = !!data.phc;
  if (data.bi !== undefined) bridgeIncome.value = !!data.bi;
  if (data.vol !== undefined) withdrawalVolatility.value = clampNum(data.vol, 0, 40, 15);
  if (data.tsr !== undefined) targetSuccessRate.value = clampNum(data.tsr, 50, 99, 50);
  if (data.cost !== undefined) etfCostRate.value = clampNum(data.cost, 0, 3, 0.2);
  if (data.vpw !== undefined) vpwReturn.value = clampNum(data.vpw, 0, 15, 4);
  if (data.rsc === 'worst' || data.rsc === 'best' || data.rsc === 'avg') returnScenario.value = data.rsc;
  if (Array.isArray(data.yp)) {
    const clampRate = (v, fallback) => clampNum(v, -15, 20, fallback);
    yieldPhases.value = data.yp.map((p, i) => {
      // Newer links carry a band (lo/hi); older links only a single rate (r).
      const hasBand = p.lo !== undefined || p.hi !== undefined;
      const lo = clampRate(hasBand ? p.lo : p.r, 5);
      const hi = clampRate(hasBand ? p.hi : p.r, lo);
      return {
        id: i + 1,
        startYear: clampYear(p.s, 1),
        endYear: clampYear(p.e, durationYears.value),
        rateMin: lo, rateMax: hi,
        customDuration: !!p.cd,
      };
    });
  }
  if (Array.isArray(data.tr)) {
    // 'o' must decode to 'once' — the value the projection and DepositsCard use.
    // ('onetime' would silently drop one-time deposits from a shared plan.)
    transactions.value = data.tr.map((t, i) => ({
      id: i + 1,
      name: typeof t.n === 'string' ? t.n : 'Einzahlung',
      amount: clampNum(t.a, 0, 1e9, 0),
      type: t.tp === 'm' ? 'monthly' : 'once',
      startYear: clampYear(t.s, 1),
      endYear: clampYear(t.e, durationYears.value),
      customDuration: !!t.cd,
    }));
  }
}

function loadFromUrl() {
  const qi = window.location.hash.indexOf('?');
  if (qi === -1) return false;
  const encoded = new URLSearchParams(window.location.hash.slice(qi)).get('s');
  if (!encoded) return false;
  try {
    const data = JSON.parse(fromBase64(encoded));
    applyState(data);
    history.replaceState(null, '', window.location.pathname + window.location.hash.slice(0, qi));
    // Update tab title so the plan is identifiable in browser history
    if (data.ic !== undefined && data.dy !== undefined) {
      document.title = `ETF-Rechner – ${(data.ic / 1000).toFixed(0)}k Startkapital, ${data.dy} Jahre`;
    }
    return true;
  } catch {
    return false;
  }
}

// --- Persistence ---
function saveToLocal() {
  const data = {
    initialCapital: initialCapital.value,
    durationYears: durationYears.value,
    reinvestGains: reinvestGains.value,
    inflationRate: inflationRate.value,
    returnScenario: returnScenario.value,
    yieldPhases: yieldPhases.value,
    transactions: transactions.value,
    monthlyNeed: monthlyNeed.value,
    withdrawalPlanYears: withdrawalPlanYears.value,
    bequest: bequest.value,
    withdrawalReturnRate: withdrawalReturnRate.value,
    withdrawalMode: withdrawalMode.value,
    pensionMonthly: pensionMonthly.value,
    pensionStartAge: pensionStartAge.value,
    withdrawalStartAge: withdrawalStartAge.value,
    pensionHasChildren: pensionHasChildren.value,
    bridgeIncome: bridgeIncome.value,
    withdrawalVolatility: withdrawalVolatility.value,
    targetSuccessRate: targetSuccessRate.value,
    etfCostRate: etfCostRate.value,
    vpwReturn: vpwReturn.value,
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

export function loadFromLocal() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return;
  try {
    const parsed = JSON.parse(saved);
    // Guard like every other scalar: a partial/foreign blob missing these keys
    // must not set them to undefined (→ NaN projection).
    if (parsed.initialCapital !== undefined) {
      const v = Number(parsed.initialCapital);
      initialCapital.value = Number.isFinite(v) ? Math.max(0, v) : 30000;
    }
    if (parsed.durationYears !== undefined) {
      const v = Number(parsed.durationYears);
      durationYears.value = Number.isFinite(v) ? Math.min(120, Math.max(1, Math.round(v))) : 15;
    }
    if (parsed.reinvestGains !== undefined) reinvestGains.value = parsed.reinvestGains;
    if (parsed.inflationRate !== undefined) {
      const rate = Number(parsed.inflationRate);
      inflationRate.value = Number.isFinite(rate) ? Math.min(20, Math.max(0, rate)) : 2.5;
    }
    if (parsed.monthlyNeed !== undefined) {
      const v = Number(parsed.monthlyNeed);
      monthlyNeed.value = Number.isFinite(v) ? Math.min(1e6, Math.max(0, v)) : 500;
    }
    if (parsed.withdrawalPlanYears !== undefined) {
      const years = Number(parsed.withdrawalPlanYears);
      withdrawalPlanYears.value = Number.isFinite(years) ? Math.min(80, Math.max(1, years)) : 30;
    }
    if (parsed.bequest !== undefined) {
      const v = Number(parsed.bequest);
      bequest.value = Number.isFinite(v) ? Math.max(0, v) : 0;
    }
    if (parsed.withdrawalReturnRate !== undefined) {
      const rate = Number(parsed.withdrawalReturnRate);
      withdrawalReturnRate.value = Number.isFinite(rate) ? Math.min(20, Math.max(0, rate)) : 6;
    }
    if (normalizeMode(parsed.withdrawalMode)) withdrawalMode.value = normalizeMode(parsed.withdrawalMode);
    if (parsed.pensionMonthly !== undefined) {
      const v = Number(parsed.pensionMonthly);
      pensionMonthly.value = Number.isFinite(v) ? Math.max(0, v) : 0;
    }
    if (parsed.pensionStartAge !== undefined) {
      const v = Number(parsed.pensionStartAge);
      pensionStartAge.value = Number.isFinite(v) ? Math.min(80, Math.max(50, v)) : 67;
    }
    if (parsed.withdrawalStartAge !== undefined) {
      const v = Number(parsed.withdrawalStartAge);
      withdrawalStartAge.value = Number.isFinite(v) ? Math.min(90, Math.max(30, v)) : 60;
    }
    if (parsed.pensionHasChildren !== undefined) pensionHasChildren.value = !!parsed.pensionHasChildren;
    if (parsed.bridgeIncome !== undefined) bridgeIncome.value = !!parsed.bridgeIncome;
    if (parsed.withdrawalVolatility !== undefined) {
      const v = Number(parsed.withdrawalVolatility);
      withdrawalVolatility.value = Number.isFinite(v) ? Math.min(40, Math.max(0, v)) : 15;
    }
    if (parsed.targetSuccessRate !== undefined) {
      const v = Number(parsed.targetSuccessRate);
      targetSuccessRate.value = Number.isFinite(v) ? Math.min(99, Math.max(50, v)) : 50;
    }
    if (parsed.etfCostRate !== undefined) {
      const v = Number(parsed.etfCostRate);
      etfCostRate.value = Number.isFinite(v) ? Math.min(3, Math.max(0, v)) : 0.2;
    }
    if (parsed.vpwReturn !== undefined) {
      const v = Number(parsed.vpwReturn);
      vpwReturn.value = Number.isFinite(v) ? Math.min(15, Math.max(0, v)) : 4;
    }
    if (parsed.returnScenario === 'worst' || parsed.returnScenario === 'best' || parsed.returnScenario === 'avg') {
      returnScenario.value = parsed.returnScenario;
    }
    // Guard like every field above: a partial/corrupt blob missing these arrays
    // must not throw (which the catch would swallow, wiping the whole restore).
    if (Array.isArray(parsed.yieldPhases)) {
      yieldPhases.value = parsed.yieldPhases.map((p) => {
        const out = { ...p };
        // Migrate single-rate phases (pre-band) to a collapsed band.
        if (out.rateMin === undefined) out.rateMin = out.rate ?? 5;
        if (out.rateMax === undefined) out.rateMax = out.rate ?? out.rateMin;
        delete out.rate;
        if (out.customDuration === undefined) out.customDuration = false;
        return out;
      });
    }
    if (Array.isArray(parsed.transactions)) {
      transactions.value = parsed.transactions.map((t) => {
        if (t.duration !== undefined && t.endYear === undefined) {
          return { ...t, endYear: t.startYear + t.duration - 1, duration: undefined, customDuration: true };
        }
        if (t.customDuration === undefined) t.customDuration = false;
        return t;
      });
    }
  } catch {
    /* ignore corrupt local storage */
  }
}

// --- Saved scenarios (lightweight named snapshots in localStorage) ---
// Each scenario is just { id, name, ts, data: serializeState() } — the same
// compact blob the share link uses, so it stays tiny. Capped at MAX_SCENARIOS,
// newest first; saving beyond the cap drops the oldest.
const SCENARIOS_KEY = 'investment_sim_scenarios_v1';
export const MAX_SCENARIOS = 10;
export const savedScenarios = ref([]);

function persistScenarios() {
  try { localStorage.setItem(SCENARIOS_KEY, JSON.stringify(savedScenarios.value)); } catch { /* quota/private mode */ }
}

export function loadScenariosFromLocal() {
  try {
    const raw = localStorage.getItem(SCENARIOS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    savedScenarios.value = Array.isArray(arr)
      ? arr.filter((s) => s && typeof s === 'object' && s.data && typeof s.data === 'object').slice(0, MAX_SCENARIOS)
      : [];
  } catch {
    savedScenarios.value = [];
  }
}

function newScenarioId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// A readable fallback name from the current plan, e.g. "30k · 15 J · dynamisch".
export function defaultScenarioName() {
  const k = Math.round(initialCapital.value / 1000);
  return `${k}k · ${durationYears.value} J · ${Math.round(Number(monthlyNeed.value) || 0)} €/M`;
}

export function saveScenario(name) {
  const item = {
    id: newScenarioId(),
    name: (typeof name === 'string' && name.trim()) || defaultScenarioName(),
    ts: Date.now(),
    data: serializeState(),
  };
  savedScenarios.value = [item, ...savedScenarios.value].slice(0, MAX_SCENARIOS);
  persistScenarios();
  return item;
}

export function applyScenario(id) {
  const item = savedScenarios.value.find((s) => s.id === id);
  if (item) applyState(item.data);
  return !!item;
}

export function deleteScenario(id) {
  savedScenarios.value = savedScenarios.value.filter((s) => s.id !== id);
  persistScenarios();
}

// --- Mutators ---
export const addPhase = () =>
  yieldPhases.value.push({ id: Date.now(), startYear: 1, endYear: durationYears.value, rateMin: 3, rateMax: 7, customDuration: false });
export const removePhase = (id) => (yieldPhases.value = yieldPhases.value.filter((p) => p.id !== id));

export const addTransaction = () =>
  transactions.value.push({ id: Date.now(), name: 'Zusätzliche Einzahlung', amount: 500, type: 'monthly', startYear: 1, endYear: durationYears.value, customDuration: false });
export const removeTransaction = (id) => (transactions.value = transactions.value.filter((t) => t.id !== id));

export const toggleCustomDuration = (item) => {
  item.customDuration = !item.customDuration;
  if (!item.customDuration) {
    item.startYear = 1;
    item.endYear = durationYears.value;
  }
};

// --- Setup wiring (call once from main.js / App.vue) ---
let initialized = false;
export function initInvestmentStore() {
  if (initialized) return;
  initialized = true;
  if (!loadFromUrl()) loadFromLocal();
  loadScenariosFromLocal();

  watch(
    [
      initialCapital,
      durationYears,
      reinvestGains,
      inflationRate,
      returnScenario,
      yieldPhases,
      transactions,
      monthlyNeed,
      withdrawalPlanYears,
      bequest,
      withdrawalReturnRate,
      withdrawalMode,
      pensionMonthly,
      pensionStartAge,
      withdrawalStartAge,
      pensionHasChildren,
      bridgeIncome,
      withdrawalVolatility,
      targetSuccessRate,
      etfCostRate,
      vpwReturn,
    ],
    () => saveToLocal(),
    { deep: true },
  );

  // Auto-extend yield phases & transactions when total duration increases
  watch(durationYears, (newVal, oldVal) => {
    if (newVal > oldVal) {
      yieldPhases.value.forEach((p) => {
        if (!p.customDuration) {
          p.startYear = 1;
          p.endYear = newVal;
        } else if (p.endYear === oldVal) {
          p.endYear = newVal;
        }
      });
      transactions.value.forEach((t) => {
        if (t.type === 'monthly' && !t.customDuration) t.endYear = newVal;
        else if (t.type === 'monthly' && t.endYear === oldVal) t.endYear = newVal;
      });
    }
  });
}
