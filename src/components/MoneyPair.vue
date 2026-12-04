<script setup>
import { computed } from 'vue';
// One € figure, shown the same way everywhere: the NOMINAL amount large (what
// actually lands in the account in that year), the same amount in TODAY'S
// purchasing power small beneath. Values arrive pre-formatted.
const props = defineProps({
  nominal: { type: String, required: true },
  real: { type: String, default: '' },
  per: { type: String, default: '' },
  note: { type: String, default: '' }, // optional context after the real value
});
// "0 € · ≈ 0 € heutige Kaufkraft" says nothing twice — drop the real line then.
const showReal = computed(() => !!props.real && !/^0 €$/.test(props.nominal));
</script>

<template>
  <span class="money">
    <span class="money-nom">{{ nominal }}<span v-if="per" class="per">{{ per }}</span></span>
    <span v-if="showReal || note" class="money-real">
      <template v-if="showReal">≈ {{ real }} heutige Kaufkraft</template><template v-if="showReal && note"> · </template>{{ note }}
    </span>
  </span>
</template>
