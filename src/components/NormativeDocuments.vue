<script setup lang="ts">
import HelpLink from './HelpLink.vue'
import { watch } from 'vue'
import { documentLabel } from '../domain/normative-documents'
import { localCalendarDate } from '../domain/pu66-review'
import {
  listDocuments,
  updateDocument,
  deleteDocument,
  documentPdfUrl,
  MAX_DOCUMENT_BYTES,
  identifyDocument,
  previewDocument,
  applyDocument,
} from '../services/local-documents'
import { getSignCatalog } from '../services/local-signs'
import { useDocumentLibrary } from '../composables/useDocumentLibrary'
import { useDocumentImport } from '../composables/useDocumentImport'
import NormativeDocumentList from './NormativeDocumentList.vue'
import NormativeDocumentImportForm from './NormativeDocumentImportForm.vue'
const props = defineProps<{
  locked?: boolean
  guided?: boolean
  headingId?: string
  fileLabel?: string
}>()
const emit = defineEmits<{ changed: []; busy: [value: boolean] }>()

const today = localCalendarDate(new Date())
const locked = () => Boolean(props.locked)
const library = useDocumentLibrary(
  { listDocuments, updateDocument, deleteDocument, getSignCatalog },
  today,
  () => emit('changed'),
  (doc) => window.confirm(`Удалить ${documentLabel(doc)} из локальной библиотеки?`),
  locked,
)
const { baseDocuments, signsStatus, checksDue, busy, error, notice } = library
const workflow = useDocumentImport(
  { identifyDocument, previewDocument, applyDocument, MAX_DOCUMENT_BYTES },
  baseDocuments,
  today,
  locked,
  library,
  async () => {
    emit('changed')
    await library.load()
  },
)
watch(
  () => busy.value || workflow.identifying.value,
  (value) => emit('busy', value),
  { immediate: true },
)
</script>

<template>
  <section class="library" :aria-labelledby="headingId ?? 'documents-title'" :class="{ guided }">
    <HelpLink section="documents" />
    <h2 :id="headingId ?? 'documents-title'">
      {{ guided ? 'Выберите и проверьте документ' : 'Нормативные документы и версии' }}
    </h2>
    <template v-if="!guided">
      <p class="hint">
        Прикрепите PDF стандартов и методических документов, по которым составляются схемы (ГОСТ Р
        52290 — знаки, ГОСТ Р 52289 — правила применения, ОДМ 218.6.019 — схемы Б.33/Б.34), и
        изменения к ним. При выходе новой версии добавьте её с датой введения: прежняя версия
        останется в библиотеке с отметкой «заменён», а приложение подскажет, если каталог знаков или
        проекты используют устаревшую версию. Файлы хранятся только в локальной базе на этом
        компьютере. Актуальность версий приложение само не проверяет — подтверждайте её раз в год.
      </p>

      <div v-if="signsStatus.kind === 'outdated'" class="warning" role="status">
        Каталог знаков загружен по версии {{ signsStatus.catalogEdition }}, а действует
        {{ documentLabel(signsStatus.document) }}. Извлеките знаки из ГОСТ этой версии в «Импорт
        Excel и знаков» (блок «Знаки из ГОСТ»).
      </div>
      <div v-else-if="signsStatus.kind === 'current'" class="ok" role="status">
        Каталог знаков соответствует действующей версии {{ documentLabel(signsStatus.document) }}.
      </div>
      <div v-if="checksDue.length" class="warning" role="status">
        Подтвердите актуальность действующих версий (проверка раз в год):
        {{ checksDue.map(documentLabel).join(', ') }}.
      </div>
    </template>
    <p v-if="busy" role="status">Работа с локальной библиотекой…</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="notice" class="notice" role="status">{{ notice }}</p>
    <NormativeDocumentList
      v-if="!guided"
      :library="library"
      :today="today"
      :locked="locked()"
      :document-pdf-url="documentPdfUrl"
    />
    <NormativeDocumentImportForm
      :workflow="workflow"
      :base-documents="baseDocuments"
      :max-bytes="MAX_DOCUMENT_BYTES"
      :busy="busy"
      :locked="locked()"
      :guided="guided"
      :file-label="fileLabel"
    />
  </section>
</template>
<style scoped>
.library.guided {
  margin: 0;
  padding: 0;
  border: 0;
  box-shadow: none;
}
.library {
  margin: 1rem 0;
  padding: 2rem;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 0.8rem;
}
h2 {
  margin-top: 0;
}
.hint {
  color: var(--color-text-muted);
  line-height: 1.5;
}
.error {
  color: var(--color-danger-text);
  font-weight: 600;
}
.notice {
  color: var(--color-success-text);
  font-weight: 600;
}
.warning,
.ok {
  margin: 0.8rem 0;
  padding: 0.6rem 0.9rem;
  border-left: 4px solid var(--color-warning-text);
  background: var(--color-warning-surface);
}
.ok {
  border-left-color: var(--color-success-text);
  background: var(--color-success-surface);
}
</style>
