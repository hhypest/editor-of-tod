<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  catalogEditionStatus,
  documentLabel,
  type DocumentRecord,
} from '../domain/normative-documents'
import { localCalendarDate } from '../domain/pu66-review'
import { signImageUrl, type SignCatalog, type SignSummary } from '../services/local-signs'
const props = defineProps<{
  signs: SignSummary[]
  signCatalog: SignCatalog | null
  documents: DocumentRecord[]
  referencedSignIds: string[]
}>()
const today = localCalendarDate(new Date())
const search = ref('')
const catalogStatus = computed(() =>
  catalogEditionStatus(props.signCatalog, props.documents, today),
)
const visible = computed(() =>
  props.signs
    .filter((sign) => sign.code.toLowerCase().includes(search.value.trim().toLowerCase()))
    .slice(0, 48),
)
const referenced = computed(() =>
  props.referencedSignIds.map((code) => ({
    code,
    found: props.signs.some((sign) => sign.code === code),
  })),
)
</script>

<template>
  <p v-if="signCatalog">
    Текущий набор: {{ signCatalog.documentCode }}, версия {{ signCatalog.edition }},
    {{ signCatalog.signCount }} знаков; импорт {{ signCatalog.importedAt }}.
  </p>
  <p v-if="catalogStatus.kind === 'outdated'" class="error" role="status">
    В библиотеке действует {{ documentLabel(catalogStatus.document) }}, а каталог знаков загружен по
    версии {{ catalogStatus.catalogEdition }}. Извлеките знаки из ГОСТ новой версии и перезакрепите
    знаки в проектах после проверки.
  </p>
  <p v-else-if="signs.length">Для прежнего импорта версия источника не указана.</p>
  <p>Найдено {{ signs.length }} знаков. Поиск показывает первые 48 совпадений.</p>
  <label for="sign-search">Номер знака</label>
  <input id="sign-search" v-model="search" type="search" placeholder="Например, 3.24_40_ж" />

  <div v-if="referenced.length" class="referenced">
    <h4>Знаки открытого проекта</h4>
    <ul>
      <li v-for="item in referenced" :key="item.code">
        {{ item.code }} — {{ item.found ? 'есть в каталоге' : 'не найден в каталоге' }}
      </li>
    </ul>
  </div>
  <div class="gallery">
    <figure v-for="sign in visible" :key="sign.code">
      <img
        :src="signImageUrl(sign.code, sign.revision)"
        :alt="`Знак ${sign.code}`"
        loading="lazy"
      />
      <figcaption>{{ sign.code }}</figcaption>
    </figure>
  </div>
</template>
<style scoped>
.error {
  color: var(--color-danger-text);
  font-weight: 600;
}
li {
  margin: 0.5rem 0;
}
input[type='search'] {
  margin: 0.4rem 0.8rem;
  padding: 0.55rem;
  border: 1px solid var(--color-border-strong);
  border-radius: 0.35rem;
  font: inherit;
}
.gallery {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
  gap: 0.7rem;
  max-height: 34rem;
  overflow: auto;
}
figure {
  margin: 0;
  padding: 0.8rem;
  border: 1px solid var(--color-border);
  border-radius: 0.4rem;
  text-align: center;
}
img {
  background: white;
  width: 100%;
  height: 6rem;
  object-fit: contain;
}
</style>
