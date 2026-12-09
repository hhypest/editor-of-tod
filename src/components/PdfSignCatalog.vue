<script setup lang="ts">
import HelpLink from './HelpLink.vue'
import { computed, ref, watch } from 'vue'
import { documentLabel, type DocumentRecord } from '../domain/normative-documents'
import { drawableWithoutImage } from '../domain/sheet-drawing'
import {
  applyPdfSigns,
  pdfSignImageUrl,
  previewPdfSigns,
  type PdfSignImage,
} from '../services/local-signs'
import { usePdfSignImport } from '../composables/usePdfSignImport'
const props = defineProps<{
  documents: readonly DocumentRecord[]
  locked: boolean
}>()
const emit = defineEmits<{ applied: []; busy: [value: boolean] }>()
const {
  documentId,
  candidates,
  plan,
  edits,
  busy,
  error,
  notice,
  filter,
  needsAttention,
  stale,
  unresolved,
  preview,
  apply,
} = usePdfSignImport({ previewPdfSigns, applyPdfSigns }, props, () => emit('applied'))
watch(busy, (value) => emit('busy', value), { immediate: true })
const search = ref('')
const shown = computed(() => {
  if (!plan.value) return []
  const query = search.value.trim()
  return plan.value.images.filter(
    (image) =>
      (filter.value === 'all' || needsAttention(image)) &&
      (!query ||
        (image.code ?? '').startsWith(query) ||
        (image.detected ?? '').startsWith(query) ||
        String(image.page) === query),
  )
})
function numberValue(image: PdfSignImage): string {
  const edit = edits.value[image.key]
  return edit === undefined ? (image.detected ?? '') : (edit ?? image.detected ?? '')
}

function included(image: PdfSignImage): boolean {
  return edits.value[image.key] !== null
}

function setNumber(image: PdfSignImage, event: Event): void {
  const value = (event.target as HTMLInputElement).value.trim()
  const next = { ...edits.value }
  // Пустое поле возвращает найденный номер; исключение — отдельной отметкой.
  if (!value || value === image.detected) delete next[image.key]
  else next[image.key] = value
  edits.value = next
}

function setIncluded(image: PdfSignImage, event: Event): void {
  const next = { ...edits.value }
  if ((event.target as HTMLInputElement).checked) delete next[image.key]
  else next[image.key] = null
  edits.value = next
}

/** Изображение из PDF для кода каталога: сам знак или его жёлтый вариант. */
function newImage(code: string): string | null {
  if (!plan.value || documentId.value === '') return null
  const yellow = code.endsWith('_ж')
  const base = yellow ? code.slice(0, -2) : code
  const image = plan.value.images.find((item) => item.code === base)
  return image ? pdfSignImageUrl(documentId.value, image.key, yellow) : null
}

const retiredDrawn = computed(() => plan.value?.retiredCodes.filter(drawableWithoutImage) ?? [])
const retiredOther = computed(
  () => plan.value?.retiredCodes.filter((code) => !drawableWithoutImage(code)) ?? [],
)
const changedShown = computed(() => plan.value?.changedCodes.slice(0, 120) ?? [])

function statusLabel(status: string): string {
  return status === 'current'
    ? ' (действует)'
    : status === 'superseded'
      ? ' (заменён)'
      : status === 'future'
        ? ' (ещё не введён)'
        : ''
}
</script>

<template>
  <div class="pdf-signs">
    <HelpLink section="signs" />
    <h4 id="pdf-sign-import">Знаки из ГОСТ</h4>
    <p>
      Программа вынимает изображения знаков из таблиц А.1–А.8 приложения А ГОСТ Р 52290 и определяет
      номер каждого по подписи под изображением. Знаки, которые по перечню стандарта допускается
      выполнять с жёлтым фоном, получают вариант «_ж». Перед записью проверьте номера; каталог
      заменяется целиком, прежние изображения остаются в истории базы на этом компьютере.
    </p>
    <p v-if="!candidates.length" class="hint">
      Прикрепите PDF ГОСТ Р 52290 в «Реестры» → «Нормативные документы» с назначением «Изображения
      знаков».
    </p>
    <template v-else>
      <label
        >Документ
        <select v-model="documentId" :disabled="busy || locked">
          <option v-for="item in candidates" :key="item.document.id" :value="item.document.id">
            {{ documentLabel(item.document) }}{{ statusLabel(item.status) }}
          </option>
        </select>
      </label>
      <button type="button" :disabled="busy || locked || documentId === ''" @click="preview">
        {{ plan ? 'Проверить снова' : 'Извлечь знаки из ГОСТ' }}
      </button>
    </template>
    <p v-if="locked" role="status">Сначала примените или отмените правки открытого проекта.</p>
    <p v-if="busy" role="status">Разбор PDF или запись каталога… Это занимает несколько секунд.</p>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <p v-if="notice" role="status">{{ notice }}</p>

    <div v-if="plan" class="import-plan">
      <p>
        Страницы {{ plan.pages?.first }}–{{ plan.pages?.last }}: изображений
        {{ plan.images.length }}, в каталог попадёт {{ plan.signCount }} знаков (с жёлтыми
        вариантами). Новых {{ plan.added }}, с изменённым изображением
        {{ plan.changedCodes.length }}, сменится только версия источника {{ plan.relabelled }}, без
        изменений {{ plan.unchanged }}, исключается из текущего набора {{ plan.retired }}.
      </p>
      <p v-if="unresolved.length" class="error" role="status">
        У {{ unresolved.length }} изображений номер не найден: укажите его или снимите отметку «в
        каталог».
      </p>
      <p v-if="plan.yellowRule" class="rule">
        {{ plan.document.code }}-{{ plan.document.edition }}, п. {{ plan.yellowRule.clause }}: «{{
          plan.yellowRule.text
        }}» Жёлтые варианты: {{ plan.yellowCodes.join(', ') || 'нет' }}.
      </p>
      <p v-else class="hint">
        Перечень знаков с жёлтым фоном в тексте PDF не найден — варианты «_ж» не создаются.
      </p>

      <fieldset class="toolbar">
        <legend>Изображения из PDF</legend>
        <label
          ><input v-model="filter" type="radio" value="attention" /> Требуют проверки ({{
            plan.images.filter(needsAttention).length
          }})</label
        >
        <label><input v-model="filter" type="radio" value="all" /> Все</label>
        <label
          >Номер или страница
          <input v-model="search" type="search" placeholder="Например, 1.34" />
        </label>
      </fieldset>
      <p class="hint">
        «Требуют проверки»: номер не найден или исправлен, несколько изображений одного номера
        (варианты «_v2», «_v3»), пример знака индивидуального проектирования (отмечен «&lt;*&gt;»).
      </p>
      <ul class="pdf-grid">
        <li
          v-for="image in shown"
          :key="image.key"
          :class="{ excluded: !included(image), missing: image.reason === 'no-label' }"
          :data-key="image.key"
        >
          <img
            :src="pdfSignImageUrl(plan.document.id, image.key)"
            :alt="`Изображение ${image.key}`"
            loading="lazy"
          />
          <span class="where">стр. {{ image.page }}{{ image.example ? ' · пример' : '' }}</span>
          <label
            >Номер
            <input
              :value="numberValue(image)"
              :disabled="busy || locked || !included(image)"
              inputmode="decimal"
              maxlength="14"
              @change="setNumber(image, $event)"
          /></label>
          <label class="check"
            ><input
              type="checkbox"
              :checked="included(image)"
              :disabled="busy || locked"
              @change="setIncluded(image, $event)"
            />
            в каталог</label
          >
          <strong v-if="image.code">{{ image.code }}</strong>
        </li>
      </ul>
      <p v-if="!shown.length" class="hint">Нет изображений по этому отбору.</p>

      <details v-if="plan.addedCodes.length">
        <summary>Новые знаки · {{ plan.addedCodes.length }}</summary>
        <p class="codes">{{ plan.addedCodes.join(', ') }}</p>
      </details>
      <details v-if="plan.retiredCodes.length" open>
        <summary>Исключаются из текущего набора · {{ plan.retiredCodes.length }}</summary>
        <p v-if="retiredOther.length" class="codes">{{ retiredOther.join(', ') }}</p>
        <p v-if="retiredDrawn.length" class="hint">
          Рисуются программой без PNG (скорость 3.24, расстояние 8.1.1, протяжённость 8.2.1):
          <span class="codes">{{ retiredDrawn.join(', ') }}</span>.
        </p>
        <p class="hint">
          Проекты с закреплёнными версиями продолжат показывать прежние PNG из истории; новые стойки
          эти коды не получат.
        </p>
      </details>
      <details v-if="plan.changedCodes.length" :open="plan.changedCodes.length <= 40">
        <summary>Изменённые изображения · {{ plan.changedCodes.length }}</summary>
        <ul class="sign-compare">
          <li v-for="code in changedShown" :key="code">
            <strong>{{ code }}</strong>
            <img :src="`/api/signs/${encodeURIComponent(code)}/image`" alt="Сейчас" />
            <span aria-hidden="true">→</span>
            <img v-if="newImage(code)" :src="newImage(code)!" alt="Из PDF" />
          </li>
        </ul>
        <p v-if="plan.changedCodes.length > changedShown.length" class="hint">
          Показаны первые {{ changedShown.length }}; остальные:
          {{ plan.changedCodes.slice(changedShown.length).join(', ') }}.
        </p>
      </details>
      <p v-if="unresolved.length && !stale" class="error" role="status">
        Запись недоступна: у {{ unresolved.length }} изображений нет номера. Укажите номер или
        снимите отметку «в каталог», затем нажмите «Проверить снова».
      </p>
      <p v-if="stale" class="error" role="status">
        Номера изменены — нажмите «Проверить снова», чтобы увидеть итог перед записью.
      </p>
      <button
        type="button"
        :disabled="
          busy ||
          locked ||
          stale ||
          unresolved.length > 0 ||
          plan.added + plan.updated + plan.retired === 0
        "
        @click="apply"
      >
        Записать каталог знаков и создать резервную копию
      </button>
    </div>
  </div>
</template>

<style scoped>
.pdf-signs {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 0.8rem;
  margin: 1rem 0;
  padding: 1rem;
  border: 1px solid var(--color-border);
  border-radius: 0.4rem;
}
.pdf-signs > h4,
.pdf-signs > p,
.import-plan {
  flex-basis: 100%;
  margin: 0;
}
.import-plan > * {
  margin: 0.6rem 0;
}
label {
  display: grid;
  gap: 0.25rem;
}
select,
input {
  padding: 0.5rem;
  font: inherit;
}
button {
  padding: 0.55rem 0.8rem;
  border: 1px solid var(--color-primary);
  border-radius: 0.35rem;
  background: var(--color-surface);
  color: var(--color-primary);
  cursor: pointer;
  font: inherit;
}
.hint {
  color: var(--color-text-muted);
  line-height: 1.5;
}
.error {
  color: var(--color-danger-text);
  font-weight: 600;
}
.rule {
  padding: 0.5rem 0.7rem;
  border-left: 3px solid var(--color-warning-text);
  background: var(--color-warning-surface);
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 1rem;
  border: 1px solid var(--color-border);
  border-radius: 0.4rem;
}
.toolbar label:not(:last-child) {
  display: flex;
  align-items: center;
  gap: 0.3rem;
}
.pdf-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr));
  gap: 0.6rem;
  max-height: 36rem;
  overflow: auto;
  padding: 0;
  list-style: none;
}
.pdf-grid li {
  display: grid;
  gap: 0.3rem;
  padding: 0.5rem;
  border: 1px solid var(--color-border);
  border-radius: 0.4rem;
  background: var(--color-surface);
}
.pdf-grid li.missing {
  border-color: var(--color-danger-text);
}
.pdf-grid li.excluded img {
  opacity: 0.3;
}
.pdf-grid img {
  width: 100%;
  height: 5rem;
  object-fit: contain;
  background: repeating-conic-gradient(#eef2f6 0 25%, #fff 0 50%) 0 0 / 12px 12px;
}
.pdf-grid input:not([type='checkbox']) {
  padding: 0.3rem;
  width: 100%;
  box-sizing: border-box;
}
.where {
  color: var(--color-text-muted);
  font-size: 0.85rem;
}
.check {
  display: flex;
  align-items: center;
  gap: 0.3rem;
}
.codes {
  font-family: ui-monospace, monospace;
  font-size: 0.85rem;
  overflow-wrap: anywhere;
}
.sign-compare {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
  gap: 0.5rem;
  padding: 0;
  list-style: none;
}
.sign-compare li {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}
.sign-compare img {
  width: 48px;
  height: 48px;
  object-fit: contain;
  border: 1px solid var(--color-border);
  background: #fff;
}
</style>
