<script setup lang="ts">
import HelpLink from './HelpLink.vue'
import { watch } from 'vue'
import {
  listPu66ImportSummaries,
  recordPu66Verification,
  listPu66Verifications,
  previewPu66Files,
  applyPu66Files,
  MAX_WEB_PU66_FILES,
} from '../services/local-pu66'
import { listDocuments } from '../services/local-documents'
import {
  listSigns,
  getSignCatalog,
  previewSignFiles,
  applySignFiles,
  MAX_WEB_SIGN_ARCHIVE_BYTES,
  MAX_WEB_SIGN_PDF_BYTES,
} from '../services/local-signs'
import { useImportedCatalogs } from '../composables/useImportedCatalogs'
import { usePu66Import } from '../composables/usePu66Import'
import { usePu66Verification } from '../composables/usePu66Verification'
import { useSignArchiveImport } from '../composables/useSignArchiveImport'
import Pu66WorkbookImport from './Pu66WorkbookImport.vue'
import Pu66VerificationList from './Pu66VerificationList.vue'
import SignArchiveImport from './SignArchiveImport.vue'
import SignCatalogList from './SignCatalogList.vue'
import PdfSignCatalog from './PdfSignCatalog.vue'
const props = defineProps<{
  referencedSignIds: string[]
  locked: boolean
  /** Меняется при правке библиотеки документов или каталога в другом разделе. */
  refreshKey?: number
  guided?: boolean
}>()
const emit = defineEmits<{ signsUpdated: []; pu66Updated: []; busy: [value: boolean] }>()
const { documents, crossings, signCatalog, signs, loading, error, load, afterChange } =
  useImportedCatalogs(
    { listPu66ImportSummaries, listSigns, getSignCatalog, listDocuments },
    () => props.refreshKey,
  )
const pu66 = usePu66Import({ previewPu66Files, applyPu66Files }, () =>
  afterChange(() => emit('pu66Updated')),
)
const verification = usePu66Verification(
  { listPu66Verifications, recordPu66Verification },
  crossings,
  load,
)
const signsChanged = () => afterChange(() => emit('signsUpdated'))
const archive = useSignArchiveImport(
  { previewSignFiles, applySignFiles },
  documents,
  () => props.locked,
  signsChanged,
)
watch(pu66.importBusy, (value) => emit('busy', value), { immediate: true })
</script>

<template>
  <section class="imported" aria-labelledby="imported-title" :class="{ guided }">
    <HelpLink section="pu66" />
    <h2 id="imported-title">
      {{ guided ? 'Выберите книги ПУ-66' : 'Импортированные локальные каталоги' }}
    </h2>
    <p v-if="!guided">
      Здесь показана краткая сводка для составителя; отдельная выборка для схемы содержит только её
      реквизиты. Полная исходная книга хранится в локальной базе. Для больших пакетов сохраняется
      командный импорт из TESTING.MD.
    </p>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <button
      v-if="!guided"
      type="button"
      :disabled="loading || verification.busy.value || pu66.importBusy.value"
      @click="load"
    >
      Обновить каталоги
    </button>
    <Pu66WorkbookImport :workflow="pu66" :max-files="MAX_WEB_PU66_FILES" />
    <template v-if="!guided">
      <Pu66VerificationList :workflow="verification" :crossings="crossings" :loading="loading" />
      <HelpLink section="signs" />
      <h3>Каталог дорожных знаков</h3>
      <PdfSignCatalog :documents="documents" :locked="locked" @applied="signsChanged" />
      <SignArchiveImport
        :workflow="archive"
        :max-archive-bytes="MAX_WEB_SIGN_ARCHIVE_BYTES"
        :max-pdf-bytes="MAX_WEB_SIGN_PDF_BYTES"
        :locked="locked"
      />
      <SignCatalogList
        :signs="signs"
        :sign-catalog="signCatalog"
        :documents="documents"
        :referenced-sign-ids="referencedSignIds"
      />
    </template>
  </section>
</template>
<style scoped>
.imported.guided {
  margin: 0;
  padding: 0;
  border: 0;
  box-shadow: none;
}
.imported {
  margin: 1rem 0;
  padding: 2rem;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 0.8rem;
}
h2 {
  margin-top: 0;
}
.error {
  color: var(--color-danger-text);
  font-weight: 600;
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
</style>
