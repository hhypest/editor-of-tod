<script setup lang="ts">
import { computed } from 'vue'
import {
  actualityCheckDue,
  documentKinds,
  documentLabel,
  normalizeDocumentCode,
  type DocumentRecord,
  type DocumentStatus,
} from '../domain/normative-documents'
import { megabytes } from '../presentation/document-library'
import type { useDocumentLibrary } from '../composables/useDocumentLibrary'

const props = defineProps<{
  library: Pick<
    ReturnType<typeof useDocumentLibrary>,
    | 'documents'
    | 'baseDocuments'
    | 'statuses'
    | 'busy'
    | 'editForm'
    | 'editingId'
    | 'startEdit'
    | 'saveEdit'
    | 'markChecked'
    | 'remove'
  >
  today: string
  locked?: boolean
  documentPdfUrl: (id: number) => string
}>()
const {
  documents,
  baseDocuments,
  statuses,
  busy,
  editForm,
  editingId,
  startEdit,
  saveEdit,
  markChecked,
  remove,
} = props.library
const byId = computed(() => new Map(documents.value.map((document) => [document.id, document])))
/** Документы по кодам: сверху группа знаков, внутри — от новой версии к старой. */
const groups = computed(() => {
  const map = new Map<string, DocumentRecord[]>()
  for (const document of baseDocuments.value) {
    const key = normalizeDocumentCode(document.code)
    map.set(key, [...(map.get(key) ?? []), document])
  }
  return [...map.entries()]
    .map(([code, items]) => ({
      code,
      items: [...items].reverse(),
      amendments: documents.value.filter((item) => items.some((base) => base.id === item.amendsId)),
    }))
    .sort(
      (a, b) =>
        Number(b.items[0]?.kind === 'signs') - Number(a.items[0]?.kind === 'signs') ||
        a.code.localeCompare(b.code),
    )
})
function statusText(document: DocumentRecord): string {
  const status: DocumentStatus | undefined = statuses.value.get(document.id)
  if (!status) return ''
  if (status.kind === 'current') return 'действует'
  if (status.kind === 'superseded') {
    const by = byId.value.get(status.by)
    return `заменён${by ? ` версией ${by.edition}` : ''}`
  }
  if (status.kind === 'future') return `вводится с ${status.from}`
  if (status.kind === 'amendment')
    return status.inForce ? 'изменение действует' : 'изменение ещё не введено'
  return 'дата введения не указана'
}
</script>

<template>
  <p v-if="!groups.length && !busy">Документов пока нет.</p>
  <article v-for="group in groups" :key="group.code" class="group">
    <h3>{{ group.code }}</h3>
    <ul>
      <li
        v-for="document in [...group.items, ...group.amendments]"
        :key="document.id"
        :class="`status-${statuses.get(document.id)?.kind}`"
      >
        <div class="row">
          <strong>
            {{ document.amendsId === null ? `Версия ${document.edition}` : document.edition }}
          </strong>
          <span class="badge">{{ statusText(document) }}</span>
          <span v-if="document.title">{{ document.title }}</span>
        </div>
        <div class="meta">
          {{ documentKinds[document.kind] }}
          · введён: {{ document.effectiveFrom || 'дата не указана' }}
          <template v-if="document.amendsId !== null">
            · изменение к версии {{ byId.get(document.amendsId)?.edition }}
          </template>
          · {{ document.filename }}, {{ megabytes(document.sizeBytes) }} МБ · актуальность
          проверена: {{ document.actualCheckedAt || 'нет' }}
          <span
            v-if="
              statuses.get(document.id)?.kind === 'current' && actualityCheckDue(document, today)
            "
            class="due"
            >— пора проверить</span
          >
        </div>
        <p v-if="document.note" class="meta">{{ document.note }}</p>
        <div class="actions">
          <a :href="documentPdfUrl(document.id)" target="_blank" rel="noopener">Открыть PDF</a>
          <button type="button" :disabled="busy || locked" @click="markChecked(document)">
            Актуальность подтверждена сегодня
          </button>
          <button type="button" :disabled="busy || locked" @click="startEdit(document)">
            Изменить сведения
          </button>
          <button type="button" :disabled="busy || locked" @click="remove(document)">
            Удалить
          </button>
        </div>
        <form v-if="editingId === document.id" class="fields" @submit.prevent="saveEdit">
          <label>Обозначение <input v-model="editForm.code" required maxlength="120" /></label>
          <label>Версия <input v-model="editForm.edition" required maxlength="60" /></label>
          <label class="wide">Название <input v-model="editForm.title" maxlength="500" /></label>
          <label
            >Назначение
            <select v-model="editForm.kind">
              <option v-for="(label, kind) in documentKinds" :key="kind" :value="kind">
                {{ label }}
              </option>
            </select>
          </label>
          <label>Дата введения <input v-model="editForm.effectiveFrom" type="date" /></label>
          <label
            >Изменение к
            <select v-model="editForm.amendsId">
              <option :value="null">— основной документ —</option>
              <option
                v-for="base in baseDocuments.filter((item) => item.id !== document.id)"
                :key="base.id"
                :value="base.id"
              >
                {{ documentLabel(base) }}
              </option>
            </select>
          </label>
          <label
            >Актуальность проверена
            <input v-model="editForm.actualCheckedAt" type="date" />
          </label>
          <label class="wide">Примечание <textarea v-model="editForm.note" rows="2" /></label>
          <div class="wide">
            <button type="submit" class="primary" :disabled="busy || locked">Сохранить</button>
            <button type="button" :disabled="busy || locked" @click="editingId = null">
              Отмена
            </button>
          </div>
        </form>
      </li>
    </ul>
  </article>
</template>
<style scoped src="../styles/document-fields.css"></style>
<style scoped>
.group {
  margin: 1.2rem 0;
  padding-top: 0.6rem;
  border-top: 1px solid var(--color-border);
}
.group ul {
  padding: 0;
  list-style: none;
}
.group li {
  margin: 0.6rem 0;
  padding: 0.6rem 0.8rem;
  border: 1px solid var(--color-border);
  border-radius: 0.45rem;
}
.group li.status-superseded {
  opacity: 0.75;
}
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
  align-items: baseline;
}
.badge {
  padding: 0.05rem 0.5rem;
  border-radius: 1rem;
  background: var(--color-surface-muted);
  font-size: 0.85rem;
}
.status-current .badge {
  background: var(--color-success-surface);
  color: var(--color-success-text);
}
.status-future .badge {
  background: var(--color-warning-surface);
}
.due {
  color: var(--color-warning-text);
  font-weight: 600;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}
</style>
