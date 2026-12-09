<script setup lang="ts">
import TermHint from './TermHint.vue'
import HelpLink from './HelpLink.vue'
import { computed, ref } from 'vue'
import { selectTemplateByWorkFront, templateLabel } from '../domain/registry'
import { useNormativeRules } from '../composables/useNormativeRules'

const { rules } = useNormativeRules()

const lengthText = ref('')
const suggestion = computed(() => {
  if (!lengthText.value.trim()) return null
  const value = Number(lengthText.value.trim().replace(',', '.'))
  if (!Number.isFinite(value) || value <= 0) return null
  return selectTemplateByWorkFront(value, rules.value)
})
</script>

<template>
  <section class="choice" aria-labelledby="choice-title">
    <HelpLink section="stage-geometry" />
    <h2 id="choice-title">Предварительный выбор варианта</h2>
    <label for="front-length"><TermHint term="front">Длина фронта работ, м</TermHint></label>
    <input
      id="front-length"
      v-model="lengthText"
      type="text"
      inputmode="decimal"
      placeholder="Например, 30"
    />
    <p v-if="lengthText && !suggestion" role="alert">Укажите положительное число в метрах.</p>
    <p v-if="suggestion" role="status">
      По принятому правилу проекта: <strong>{{ templateLabel(suggestion.code) }}</strong>. Фронт до
      {{ rules.b34MaxFrontMetres }} м включительно — Б.34, больше — Б.33 ({{
        rules.sources['project-b34-max-front']
      }}).
    </p>
    <p class="hint">
      Показан только выбор по длине: условия пропуска транспорта, видимость, интенсивность и
      применимость схемы здесь не проверяются. Для длинного фронта в пределах переезда на этапе 2
      можно явно выбрать Б.34 с частичным фронтом. Сплошной Б.34 свыше порога недоступен. Знаки не
      расставляются автоматически.
    </p>
  </section>
</template>

<style scoped>
.choice {
  margin: 1rem 0;
  padding: 2rem;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 0.8rem;
}
h2 {
  margin-top: 0;
}
label {
  display: block;
  margin-bottom: 0.5rem;
  font-weight: 600;
}
input {
  padding: 0.6rem;
  border: 1px solid var(--color-border-strong);
  border-radius: 0.35rem;
  font: inherit;
  max-width: 18rem;
  width: 100%;
  box-sizing: border-box;
}
.hint {
  color: var(--color-text-muted);
  line-height: 1.5;
}
</style>
