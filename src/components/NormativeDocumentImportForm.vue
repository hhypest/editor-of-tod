<script setup lang="ts">
import { ref, watch } from 'vue'
import { documentKinds, documentLabel, type DocumentRecord } from '../domain/normative-documents'
import type { useDocumentImport } from '../composables/useDocumentImport'
import { megabytes } from '../presentation/document-library'
const props = defineProps<{
  workflow: ReturnType<typeof useDocumentImport>
  baseDocuments: DocumentRecord[]
  busy: boolean
  locked?: boolean
  guided?: boolean
  fileLabel?: string
  maxBytes: number
}>()
const {
  file,
  form,
  preview,
  identification,
  identifying,
  identificationError,
  filenameSuggestion,
  identificationChoice,
  effectText,
  chooseFile,
  metaEdited,
  useCandidate,
  useManualMeta,
  useFilenameMeta,
  check,
  add,
} = props.workflow
const fileInput = ref<HTMLInputElement | null>(null)
watch(file, (value) => {
  if (!value && fileInput.value) fileInput.value.value = ''
})
</script>

<template>
  <h3 v-if="!guided">Добавить документ или новую версию</h3>
  <p v-if="locked" role="status">Сначала примените или отмените правки открытого проекта.</p>
  <form class="fields" @submit.prevent="check">
    <label class="wide">
      {{ guided ? (fileLabel ?? 'Файл документа (PDF)') : 'PDF' }} (до
      {{ maxBytes / 1024 / 1024 }} МБ)
      <input
        ref="fileInput"
        :class="{ 'guided-file': guided }"
        :tabindex="guided ? -1 : undefined"
        type="file"
        accept=".pdf,application/pdf"
        :disabled="busy || locked"
        @change="chooseFile(fileInput?.files?.[0] ?? null)"
      />
      <template v-if="guided">
        <button
          type="button"
          :disabled="busy || locked || identifying"
          @click.prevent="fileInput?.click()"
        >
          Выбрать файл
        </button>
        <span class="selected-file">{{ file?.name ?? 'Файл не выбран' }}</span>
      </template>
    </label>
    <div class="wide identification" aria-live="polite">
      <p v-if="identifying" role="status">Определение документа по тексту первых страниц PDF…</p>
      <p v-if="identificationError" class="warning">{{ identificationError }}</p>
      <template v-if="identification">
        <p v-if="identification.status === 'ambiguous'" class="warning">
          Найдено несколько обозначений. Выберите нужное или заполните сведения вручную.
        </p>
        <p v-if="identification.filenameConflict" class="warning">
          Обозначение в имени файла не совпадает с текстом PDF. Сверьте сведения перед добавлением.
        </p>
        <p v-if="identification.status === 'no-text'" class="warning">
          На первых {{ identification.pagesRead }} страницах нет текстового слоя. Для скана
          заполните сведения вручную.
        </p>
        <p v-else-if="identification.status === 'unrecognized'" class="warning">
          На первых {{ identification.pagesRead }} страницах заголовок документа не определён.
          Заполните сведения вручную.
        </p>
        <article
          v-for="candidate in identification.candidates"
          :key="`${candidate.code}/${candidate.edition}`"
          class="candidate"
        >
          <strong>{{ candidate.code }} — {{ candidate.edition || 'версия не определена' }}</strong>
          <p v-if="candidate.code === 'ПДД'" class="hint">
            Постановление от 23.10.1993 № 1090. Укажите дату версии и отдельно дату её введения:
            дата постановления и дата версии не подтверждают вступление изменений в силу.
          </p>
          <p v-if="candidate.title">{{ candidate.title }}</p>
          <p class="meta">
            {{
              candidate.documentType === 'base'
                ? 'Основной документ'
                : candidate.documentType === 'amendment'
                  ? `Изменение к версии ${candidate.baseEdition}`
                  : `Поправка к версии ${candidate.baseEdition}`
            }}
            · стр. PDF {{ candidate.page }} · {{ documentKinds[candidate.kind] }}
          </p>
          <button type="button" :disabled="busy || locked" @click="useCandidate(candidate)">
            Использовать сведения
          </button>
        </article>
      </template>
      <template v-if="file && !identifying">
        <p v-if="filenameSuggestion.code" class="meta">
          По имени файла: {{ filenameSuggestion.code }} {{ filenameSuggestion.edition }}. Имя файла
          не подтверждает содержание или актуальность версии.
        </p>
        <button
          v-if="filenameSuggestion.code"
          type="button"
          :disabled="busy || locked"
          @click="useFilenameMeta"
        >
          Использовать сведения из имени файла
        </button>
        <button type="button" :disabled="busy || locked" @click="useManualMeta">
          Заполнить вручную
        </button>
        <p v-if="identificationChoice === 'candidate'" class="hint">
          Сведения подставлены. Проверьте поля, дату введения и связь изменения с основным
          документом.
        </p>
        <p v-else-if="identificationChoice === 'manual'" class="hint">
          Используются сведения, введённые вручную. Сверьте их по PDF.
        </p>
        <p v-else class="hint">
          Примите найденные сведения или выберите ручное заполнение. Введённые вручную поля
          сохранены.
        </p>
      </template>
    </div>
    <template v-if="!guided || (file && identificationChoice)">
      <label
        >Обозначение
        <input
          v-model="form.code"
          :disabled="busy || locked"
          required
          maxlength="120"
          placeholder="ГОСТ Р 52290"
          @input="metaEdited('code')"
      /></label>
      <label
        >Версия
        <input
          v-model="form.edition"
          :disabled="busy || locked"
          required
          maxlength="60"
          placeholder="2024 или «Изменение № 1»"
          @input="metaEdited('edition')"
      /></label>
      <label class="wide"
        >Название
        <input
          v-model="form.title"
          :disabled="busy || locked"
          maxlength="500"
          placeholder="Технические средства организации дорожного движения. Знаки дорожные…"
          @input="metaEdited('title')"
      /></label>
      <label
        >Назначение
        <select v-model="form.kind" :disabled="busy || locked" @change="metaEdited('kind')">
          <option v-for="(label, kind) in documentKinds" :key="kind" :value="kind">
            {{ label }}
          </option>
        </select>
      </label>
      <label
        >Дата введения в действие
        <input
          v-model="form.effectiveFrom"
          type="date"
          :disabled="busy || locked"
          @input="preview = null"
        />
      </label>
      <label
        >Изменение к документу
        <select v-model="form.amendsId" :disabled="busy || locked" @change="metaEdited('amendsId')">
          <option :value="null">— основной документ (новая версия) —</option>
          <option v-for="base in baseDocuments" :key="base.id" :value="base.id">
            {{ documentLabel(base) }}
          </option>
        </select>
      </label>
      <label
        >Актуальность проверена
        <input v-model="form.actualCheckedAt" type="date" :disabled="busy || locked" />
      </label>
      <label class="wide"
        >Примечание
        <textarea
          v-model="form.note"
          :disabled="busy || locked"
          rows="2"
          placeholder="Откуда получен документ, приказ о введении и т. п."
        />
      </label>
    </template>
    <div class="wide">
      <button
        type="submit"
        :disabled="busy || locked || !file || identifying || !identificationChoice"
      >
        Проверить документ
      </button>
    </div>
  </form>
  <div v-if="preview" class="preview" role="status">
    <p>
      {{ preview.filename }}, {{ megabytes(preview.sizeBytes) }} МБ,
      <template v-if="!guided"
        >SHA-256 <code>{{ preview.sha256 }}</code></template
      >
    </p>
    <p v-if="preview.duplicate" class="error">
      Этот PDF уже есть в библиотеке: {{ documentLabel(preview.duplicate) }}.
    </p>
    <p v-else>{{ effectText }}</p>
    <button
      type="button"
      class="primary"
      :disabled="busy || locked || Boolean(preview.duplicate)"
      @click="add"
    >
      Добавить в библиотеку и создать резервную копию
    </button>
  </div>
</template>
<style scoped src="../styles/document-fields.css"></style>
<style scoped>
.guided-file {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}
.selected-file {
  font-weight: 400;
  overflow-wrap: anywhere;
}
.preview code {
  overflow-wrap: anywhere;
}
.candidate {
  margin: 0.7rem 0;
  padding: 0.8rem;
  border: 1px solid var(--color-border-strong);
  border-radius: 0.4rem;
}
</style>
