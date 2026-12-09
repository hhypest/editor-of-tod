<script setup lang="ts">
import HelpLink from './HelpLink.vue'
import { ref, watch } from 'vue'
import { localCalendarDate } from '../domain/pu66-review'
import { exclusionReasons } from '../domain/pu66-lifecycle'
import type { usePu66Import } from '../composables/usePu66Import'
const props = defineProps<{ workflow: ReturnType<typeof usePu66Import>; maxFiles: number }>()
const {
  importFiles,
  importPlan,
  importBusy,
  restoreKeys,
  restoreActor,
  restoreDate,
  importReady,
  error,
  notice,
  selectImportFiles,
  previewImport,
  applyImport,
} = props.workflow
const importInput = ref<HTMLInputElement | null>(null)
watch(importFiles, (files) => {
  if (!files.length && importInput.value) importInput.value.value = ''
})
</script>

<template>
  <p v-if="error" role="alert" class="error">{{ error }}</p>
  <p v-if="notice" role="status">{{ notice }}</p>
  <div class="verification-form">
    <HelpLink section="pu66" />
    <h3 id="pu66-import">Импорт ПУ-66 из Excel</h3>
    <p>
      Выберите до {{ maxFiles }} разрешённых файлов XLSX размером до 4 МБ каждый (всего до 40 МБ) —
      один просмотр и одна резервная копия на пакет. Сначала просмотрите план, затем подтвердите
      запись. Книги обрабатываются только на этом компьютере; перед изменением базы создаётся
      резервная копия.
    </p>
    <label>
      Книги ПУ-66
      <input
        ref="importInput"
        type="file"
        accept=".xlsx"
        multiple
        :disabled="importBusy"
        @change="selectImportFiles(Array.from(importInput?.files ?? []))"
      />
    </label>
    <button type="button" :disabled="importBusy || !importFiles.length" @click="previewImport">
      Просмотреть изменения
    </button>
    <p v-if="importBusy" role="status">Проверка книг или запись в локальную базу…</p>
    <div v-if="importPlan" class="import-plan">
      <p>
        Новых: {{ importPlan.added }}; обновлений: {{ importPlan.updated }}; без изменений:
        {{ importPlan.unchanged }}. Возврат в действующие: {{ importPlan.restored }}.
      </p>
      <ul>
        <li v-for="item in importPlan.items" :key="item.referenceId">
          {{ item.filename }} — {{ item.location }}; {{ item.roadName || 'дорога не указана' }}:
          {{
            item.action === 'add'
              ? 'новая карточка'
              : item.action === 'update'
                ? `обновление версии ${item.currentRevision}`
                : `версия ${item.currentRevision} без изменений`
          }}.
          <template v-if="item.status?.excluded && item.status.event">
            <p>
              Исключена {{ item.status.event.date }}:
              {{ item.status.event.reason ? exclusionReasons[item.status.event.reason] : '' }}.
              {{ item.status.event.comment }} Обновление книги сохраняет статус исключения.
            </p>
            <label
              ><input
                v-model="restoreKeys"
                type="checkbox"
                :value="item.referenceId"
                :disabled="importBusy"
              />
              Вернуть эту карточку в действующие при импорте</label
            >
          </template>
        </li>
      </ul>
      <div v-if="restoreKeys.length">
        <label
          >Дата возврата
          <input
            v-model="restoreDate"
            type="date"
            :max="localCalendarDate(new Date())"
            :disabled="importBusy"
        /></label>
        <label
          >Кто возвращает <input v-model="restoreActor" maxlength="240" :disabled="importBusy"
        /></label>
      </div>
      <p v-if="!importReady">
        Параметры возврата изменились. Нажмите «Просмотреть изменения» ещё раз перед записью.
      </p>
      <button
        type="button"
        :disabled="
          importBusy ||
          !importReady ||
          importPlan.added + importPlan.updated + importPlan.restored === 0
        "
        @click="applyImport"
      >
        Подтвердить импорт и создать резервную копию
      </button>
    </div>
  </div>
</template>
<style scoped src="../styles/registry-import-fields.css"></style>
