<script setup lang="ts">
import HelpLink from './HelpLink.vue'
import { ref, watch } from 'vue'
import { documentLabel } from '../domain/normative-documents'
import type { useSignArchiveImport } from '../composables/useSignArchiveImport'
const props = defineProps<{
  workflow: ReturnType<typeof useSignArchiveImport>
  locked: boolean
  maxArchiveBytes: number
  maxPdfBytes: number
}>()
const {
  signArchive,
  signPdf,
  signDocumentId,
  signDocuments,
  signDocumentCode,
  signEdition,
  signPlan,
  signBusy,
  signError,
  signNotice,
  changeSignFiles,
  previewSigns,
  applySigns,
} = props.workflow
const signZipInput = ref<HTMLInputElement | null>(null)
const signPdfInput = ref<HTMLInputElement | null>(null)
watch(signArchive, (file) => {
  if (!file && signZipInput.value) signZipInput.value.value = ''
})
watch(signPdf, (file) => {
  if (!file && signPdfInput.value) signPdfInput.value.value = ''
})
</script>

<template>
  <details class="zip-import">
    <summary id="sign-import">Загрузка знаков из ZIP (прежний способ)</summary>
    <HelpLink section="signs" />
    <div class="verification-form">
      <p>
        Для PDF без таблиц изображений (например, отсканированного) каталог можно загрузить из
        архива с парами PNG «с номером» и «без номера». Укажите версию ГОСТ, с которой сверяли
        архив. Файлы остаются только в локальной базе, перед заменой создаётся резервная копия.
        Отсутствующие в новом архиве коды исключаются из текущего каталога, прежние версии PNG
        сохраняются в базе на этом компьютере.
      </p>
      <p v-if="locked" role="status">Сначала примените или отмените правки открытого проекта.</p>
      <label
        >Документ из библиотеки
        <select v-model="signDocumentId" :disabled="signBusy || locked">
          <option value="">Не выбран — указать код и версию вручную</option>
          <option v-for="item in signDocuments" :key="item.document.id" :value="item.document.id">
            {{ documentLabel(item.document)
            }}{{ item.document.title ? ` — ${item.document.title}` : ''
            }}{{
              item.status === 'current'
                ? ' (действует)'
                : item.status === 'superseded'
                  ? ' (заменён)'
                  : item.status === 'future'
                    ? ' (ещё не введён)'
                    : ''
            }}
          </option>
        </select>
      </label>
      <p v-if="!signDocuments.length" class="hint">
        PDF стандарта можно прикрепить в «Реестры» → «Нормативные документы»: тогда код, версия и
        хеш PDF берутся из библиотеки, а приложение подскажет, когда каталог знаков устарел.
      </p>
      <template v-if="signDocumentId === ''">
        <label
          >Документ
          <input v-model="signDocumentCode" maxlength="120" :disabled="signBusy || locked"
        /></label>
        <label
          >Версия <input v-model="signEdition" maxlength="120" :disabled="signBusy || locked"
        /></label>
      </template>
      <label>
        ZIP знаков (до {{ maxArchiveBytes / 1024 / 1024 }} МБ)
        <input
          ref="signZipInput"
          type="file"
          accept=".zip"
          :disabled="signBusy || locked"
          @change="changeSignFiles(signZipInput?.files?.[0] ?? null, 'zip')"
        />
      </label>
      <label v-if="signDocumentId === ''">
        PDF ГОСТ для хеша (необязательно, до {{ maxPdfBytes / 1024 / 1024 }} МБ)
        <input
          ref="signPdfInput"
          type="file"
          accept=".pdf"
          :disabled="signBusy || locked"
          @change="changeSignFiles(signPdfInput?.files?.[0] ?? null, 'pdf')"
        />
      </label>
      <button type="button" :disabled="signBusy || locked || !signArchive" @click="previewSigns">
        Просмотреть изменения знаков
      </button>
      <p v-if="signBusy" role="status">Проверка или запись локального каталога…</p>
      <p v-if="signError" role="alert" class="error">{{ signError }}</p>
      <p v-if="signNotice" role="status">{{ signNotice }}</p>
      <div v-if="signPlan" class="import-plan">
        <p>
          В архиве {{ signPlan.signCount }} знаков: новых {{ signPlan.added }}, с изменённым
          изображением {{ signPlan.changedCodes.length }}, сменится только версия источника
          {{ signPlan.relabelled }}, без изменений {{ signPlan.unchanged }}, исключается из текущего
          набора {{ signPlan.retired }}. Источник: {{ signPlan.source.documentCode }}, версия
          {{ signPlan.source.edition
          }}{{
            signPlan.source.pdfSha256
              ? `, PDF SHA-256 ${signPlan.source.pdfSha256}`
              : ', PDF не выбран'
          }}.
        </p>
        <details v-if="signPlan.addedCodes.length">
          <summary>Новые знаки · {{ signPlan.addedCodes.length }}</summary>
          <p class="codes">{{ signPlan.addedCodes.join(', ') }}</p>
        </details>
        <details v-if="signPlan.retiredCodes.length" open>
          <summary>Исключаются из текущего набора · {{ signPlan.retiredCodes.length }}</summary>
          <p class="codes">{{ signPlan.retiredCodes.join(', ') }}</p>
          <p class="hint">
            Проекты с закреплёнными версиями продолжат показывать прежние PNG из истории; новые
            стойки эти коды не получат.
          </p>
        </details>
        <details v-if="signPlan.changedCodes.length" open>
          <summary>Изменённые изображения · {{ signPlan.changedCodes.length }}</summary>
          <ul class="sign-compare">
            <li v-for="item in signPlan.changedPreviews" :key="item.code">
              <strong>{{ item.code }}</strong>
              <img :src="`/api/signs/${encodeURIComponent(item.code)}/image`" alt="Сейчас" />
              <span aria-hidden="true">→</span>
              <img :src="item.image" alt="В новом архиве" />
            </li>
          </ul>
          <p v-if="signPlan.changedCodes.length > signPlan.changedPreviews.length" class="hint">
            Показаны первые {{ signPlan.changedPreviews.length }}; остальные:
            {{ signPlan.changedCodes.slice(signPlan.changedPreviews.length).join(', ') }}.
          </p>
        </details>
        <button
          type="button"
          :disabled="
            signBusy || locked || signPlan.added + signPlan.updated + signPlan.retired === 0
          "
          @click="applySigns"
        >
          Подтвердить каталог и создать резервную копию
        </button>
      </div>
    </div>
  </details>
</template>
<style scoped src="../styles/registry-import-fields.css"></style>
<style scoped>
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
.zip-import {
  margin: 1rem 0;
}
.zip-import summary {
  font-weight: 600;
  cursor: pointer;
}
img {
  width: 100%;
  height: 6rem;
  object-fit: contain;
}
</style>
