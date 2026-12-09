<script setup lang="ts">
import HelpLink from './HelpLink.vue'
import { templateLabel } from '../domain/registry'
import { computed, onMounted, onScopeDispose, ref, watch } from 'vue'
import type { ProjectRevision, ProjectSummary } from '../domain/local-projects'
import { exportSchemeJson } from '../domain/import'
import { similarProjectSettings, type SimilarProjectSettings } from '../domain/similar-project'
import {
  getLocalProject,
  manageLocalProject,
  getLocalRevision,
  listLocalProjects,
  listLocalRevisions,
} from '../services/local-projects'

const props = defineProps<{
  activeId: string | null
  activeRevision: number | null
  refreshKey: number
  locked: boolean
}>()
const emit = defineEmits<{
  open: [id: string]
  restore: [id: string, sourceRevision: number, expectedRevision: number]
  similar: [settings: SimilarProjectSettings]
  create: []
}>()

const projects = ref<ProjectSummary[]>([])
const historyId = ref<string | null>(null)
const revisions = ref<ProjectRevision[]>([])
const busy = ref(false)
const error = ref('')
const notice = ref('')
const query = ref('')
const archive = ref(false)
const sort = ref<'recent' | 'oldest' | 'variant'>('recent')
const variant = ref('')
const editing = ref<ProjectSummary | null>(null)
const note = ref('')
let generation = 0
onScopeDispose(() => {
  generation++
})
function selectArchive(value: boolean) {
  if (archive.value === value) return
  archive.value = value
  editing.value = null
  historyId.value = null
}
function editNote(project: ProjectSummary) {
  editing.value = project
  note.value = project.note
}
async function changeProject(
  project: ProjectSummary,
  change: Parameters<typeof manageLocalProject>[1],
) {
  if (busy.value || props.locked) return
  if (
    change.action === 'archive' &&
    !window.confirm(
      'Перенести проект «' +
        project.referenceId +
        '» в архив? Программа сначала сохранит резервную копию базы. Все версии проекта можно вернуть из архива.',
    )
  )
    return
  busy.value = true
  notice.value = error.value = ''
  try {
    const receipt = await manageLocalProject(project, change)
    editing.value = null
    notice.value = receipt.backup
      ? 'Проект перенесён в архив. Резервная копия: ' + receipt.backup
      : change.action === 'note'
        ? 'Заметка сохранена.'
        : 'Проект возвращён в «Мои проекты».'
    await load()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось изменить проект.'
  } finally {
    busy.value = false
  }
}
async function startSimilar(project: ProjectSummary) {
  if (busy.value || props.locked) return
  const started = generation
  busy.value = true
  notice.value = error.value = ''
  try {
    const record = await getLocalProject(project.id)
    if (started !== generation || props.locked) return
    if (record.revision !== project.revision)
      throw new Error('Проект изменился. Обновите список и выберите проект снова.')
    emit('similar', similarProjectSettings(record.scheme))
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось открыть исходный проект.'
  } finally {
    if (started === generation) busy.value = false
  }
}

/** Поиск по словам: каждое слово запроса должно встретиться в сведениях проекта. */
const visible = computed(() => {
  const words = query.value
    .toLocaleLowerCase('ru-RU')
    .replace(/ё/g, 'е')
    .split(/\s+/)
    .filter(Boolean)
  return projects.value
    .filter((project) => {
      if (
        Boolean(project.archivedAt) !== archive.value ||
        (variant.value && project.templateCode !== variant.value)
      )
        return false
      const text = [
        project.note,
        project.referenceId,
        project.locationText,
        project.crossingLocation,
        project.roadName,
        project.directionLeft,
        project.directionRight,
        project.workDescription,
        templateLabel(project.templateCode),
      ]
        .join(' ')
        .toLocaleLowerCase('ru-RU')
        .replace(/ё/g, 'е')
      return words.every((word) => text.includes(word))
    })
    .sort(
      (a, b) =>
        (sort.value === 'variant' ? a.templateCode.localeCompare(b.templateCode) : 0) ||
        (sort.value === 'oldest'
          ? a.updatedAt.localeCompare(b.updatedAt)
          : b.updatedAt.localeCompare(a.updatedAt)) ||
        a.id.localeCompare(b.id),
    )
})

function versionsLabel(count: number): string {
  const mod10 = count % 10
  const mod100 = count % 100
  const word =
    mod10 === 1 && mod100 !== 11
      ? 'версия'
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? 'версии'
        : 'версий'
  return `${count} ${word}`
}

async function load(): Promise<void> {
  busy.value = true
  error.value = ''
  const request = ++generation
  try {
    const result = await listLocalProjects()
    if (request !== generation) return
    projects.value = result
    const selected = historyId.value
    if (selected) {
      const row = result.find((project) => project.id === selected && !project.archivedAt)
      const history = row ? await listLocalRevisions(selected) : []
      if (request === generation && selected === historyId.value) {
        revisions.value = history
        if (!row) historyId.value = null
      }
    }
  } catch (cause) {
    if (request === generation)
      error.value = cause instanceof Error ? cause.message : 'Не удалось загрузить список проектов.'
  } finally {
    if (request === generation) busy.value = false
  }
}

onMounted(load)
watch(() => props.refreshKey, load)

async function toggleHistory(id: string): Promise<void> {
  if (historyId.value === id) {
    historyId.value = null
    revisions.value = []
    return
  }
  busy.value = true
  error.value = ''
  historyId.value = id
  try {
    revisions.value = await listLocalRevisions(id)
  } catch (cause) {
    revisions.value = []
    error.value = cause instanceof Error ? cause.message : 'Не удалось открыть список версий.'
  } finally {
    busy.value = false
  }
}

async function downloadRevision(id: string, revision: number): Promise<void> {
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    const { scheme } = await getLocalRevision(id, revision)
    const content = exportSchemeJson(scheme)
    const name = scheme.crossing.referenceId.replace(/[^\p{L}\p{N}_-]/gu, '_').slice(0, 60)
    const objectUrl = URL.createObjectURL(
      new Blob([content], { type: 'application/json;charset=utf-8' }),
    )
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = `scheme_${name || 'crossing'}_local_r${revision}.json`
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000)
    notice.value = `Версия ${revision} скачана в отдельный файл проекта.`
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось скачать версию.'
  } finally {
    busy.value = false
  }
}

function dateLabel(value: string): string {
  return new Date(value).toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
</script>

<template>
  <section aria-labelledby="local-projects-title">
    <HelpLink section="saved-projects" />
    <h2 id="local-projects-title">Сохранённые проекты</h2>
    <p class="hint">
      Проекты, сохранённые на этом компьютере. Нажмите «Открыть», чтобы продолжить работу. Каждое
      сохранение хранится отдельной версией — к любой из них можно вернуться.
    </p>
    <div class="toolbar" role="group" aria-label="Список проектов">
      <button
        type="button"
        :aria-pressed="!archive"
        :disabled="busy || locked"
        @click="selectArchive(false)"
      >
        Действующие
      </button>
      <button
        type="button"
        :aria-pressed="archive"
        :disabled="busy || locked"
        @click="selectArchive(true)"
      >
        Архив
      </button>
    </div>
    <div class="toolbar">
      <label class="search"
        >Найти проект
        <input
          v-model="query"
          type="search"
          placeholder="Переезд, участок, дорога или направление"
          autocomplete="off"
      /></label>
      <label
        >Вариант
        <select v-model="variant" aria-label="Вариант">
          <option value="">Все варианты</option>
          <option value="b33">Б.33</option>
          <option value="b34">Б.34</option>
        </select></label
      >
      <label
        >Сортировка
        <select v-model="sort">
          <option value="recent">Сначала новые</option>
          <option value="oldest">Сначала старые</option>
          <option value="variant">По варианту</option>
        </select></label
      >
      <button type="button" class="quiet" :disabled="busy || locked" @click="load">
        Обновить список
      </button>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="notice" class="hint" role="status">{{ notice }}</p>
    <p v-if="busy && !projects.length" class="hint" role="status">Загружаю список проектов…</p>
    <div v-else-if="!projects.length && !archive" class="empty">
      <p>Сохранённых проектов пока нет.</p>
      <p class="hint">
        Начните новый проект по карточке ПУ-66 — после первого сохранения он появится здесь.
      </p>
      <button type="button" class="primary" @click="emit('create')">Новый проект</button>
    </div>
    <p v-else-if="!visible.length" class="hint" role="status">
      {{
        query.trim()
          ? 'Ничего не найдено по запросу «' + query.trim() + '».'
          : archive
            ? 'В архиве нет проектов с выбранными условиями.'
            : 'Нет действующих проектов с выбранными условиями.'
      }}
    </p>
    <ul v-else class="project-list">
      <li
        v-for="project in visible"
        :key="project.id"
        :class="{ current: project.id === activeId }"
      >
        <div class="summary">
          <p class="title">
            <strong>Переезд {{ project.referenceId }}</strong>
            <span class="badge">{{ templateLabel(project.templateCode) }}</span>
            <span v-if="project.id === activeId" class="badge open">открыт сейчас</span>
          </p>
          <p v-if="project.crossingLocation || project.roadName" class="line">
            {{ [project.crossingLocation, project.roadName].filter(Boolean).join(' · ') }}
          </p>
          <p class="line">
            Участок: {{ project.locationText || 'не указан' }}
            <template v-if="project.directionLeft || project.directionRight">
              · направления: {{ project.directionLeft || '—' }} /
              {{ project.directionRight || '—' }}
            </template>
          </p>
          <p v-if="project.workDescription" class="line">Работы: {{ project.workDescription }}</p>
          <p v-if="project.note" class="line project-note">Заметка: {{ project.note }}</p>
          <p v-if="project.archivedAt" class="line">
            В архиве с {{ dateLabel(project.archivedAt) }}
          </p>
          <p class="meta">
            Изменён {{ dateLabel(project.updatedAt) }} · {{ versionsLabel(project.revision) }}
          </p>
        </div>
        <div v-if="!archive" class="actions">
          <button
            type="button"
            class="primary"
            :disabled="busy || locked"
            @click="emit('open', project.id)"
          >
            {{ project.id === activeId ? 'Открыть заново' : 'Открыть' }}
          </button>
          <button
            type="button"
            :aria-expanded="historyId === project.id"
            :disabled="busy || locked"
            @click="toggleHistory(project.id)"
          >
            {{ historyId === project.id ? 'Скрыть версии' : 'Версии' }}
          </button>
          <button type="button" :disabled="busy || locked" @click="startSimilar(project)">
            Создать похожий
          </button>
          <button type="button" :disabled="busy || locked" @click="editNote(project)">
            Заметка
          </button>
          <button
            type="button"
            :disabled="busy || locked"
            @click="changeProject(project, { action: 'archive' })"
          >
            В архив
          </button>
        </div>
        <div v-else class="actions">
          <button
            type="button"
            :disabled="busy || locked"
            @click="changeProject(project, { action: 'unarchive' })"
          >
            Вернуть из архива
          </button>
        </div>
        <form
          v-if="editing?.id === project.id"
          class="history"
          @submit.prevent="changeProject(editing, { action: 'note', note })"
        >
          <label
            >Заметка к проекту<textarea
              v-model="note"
              maxlength="2000"
              rows="3"
              :disabled="busy || locked"
            />
          </label>
          <button type="submit" :disabled="busy || locked">Сохранить заметку</button>
          <button type="button" :disabled="busy" @click="editing = null">Отмена</button>
        </form>
        <div v-if="historyId === project.id" class="history">
          <p v-if="activeId !== project.id || activeRevision !== project.revision" class="hint">
            Чтобы вернуться к прежней версии, сначала откройте последнюю версию проекта. Возврат
            создаёт новую версию, прежние остаются в списке.
          </p>
          <ul class="revisions">
            <li v-for="revision in revisions" :key="revision.revision">
              <span
                >Версия {{ revision.revision }} · {{ dateLabel(revision.updatedAt) }}
                <em v-if="revision.revision === project.revision">(последняя)</em></span
              >
              <div class="actions">
                <button
                  type="button"
                  :disabled="busy || locked"
                  @click="downloadRevision(project.id, revision.revision)"
                >
                  Скачать файл
                </button>
                <button
                  v-if="revision.revision !== project.revision"
                  type="button"
                  :disabled="
                    busy || locked || activeId !== project.id || activeRevision !== project.revision
                  "
                  @click="emit('restore', project.id, revision.revision, project.revision)"
                >
                  Вернуться к этой версии
                </button>
              </div>
            </li>
          </ul>
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
h2 {
  margin: 0 0 0.5rem;
  font-size: 1.4rem;
}
.hint {
  color: var(--color-text-muted);
  font-size: 0.9rem;
  line-height: 1.5;
}
.error {
  color: var(--color-danger-text);
  font-weight: 600;
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.6rem 1rem;
  margin: 0.8rem 0;
}
.search {
  flex: 1 1 18rem;
  font-size: 0.9rem;
  font-weight: 600;
}
.search input {
  display: block;
  width: 100%;
  box-sizing: border-box;
  margin-top: 0.3rem;
  padding: 0.55rem;
  border: 1px solid var(--color-border-strong);
  border-radius: 0.35rem;
  font: inherit;
  font-weight: 400;
}
.empty {
  padding: 1rem;
  border: 1px dashed var(--color-border);
  border-radius: 0.45rem;
}
.empty p {
  margin: 0 0 0.6rem;
}
.project-list,
.revisions {
  list-style: none;
  padding: 0;
  margin: 0;
}
.project-list > li {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.4rem 1rem;
  margin-bottom: 0.7rem;
  padding: 0.85rem 1rem;
  border: 1px solid var(--color-border);
  border-radius: 0.45rem;
}
.project-list > li.current {
  border-color: var(--color-primary);
  background: var(--color-surface-muted);
}
.summary p {
  margin: 0 0 0.2rem;
  overflow-wrap: anywhere;
}
.title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}
.badge {
  padding: 0.05rem 0.45rem;
  border-radius: 1rem;
  background: var(--color-surface-muted);
  color: var(--color-text);
  font-size: 0.8rem;
}
.badge.open {
  background: var(--color-primary);
  color: var(--color-on-primary);
}
.line {
  color: var(--color-text);
  font-size: 0.92rem;
}
.meta {
  color: var(--color-text-muted);
  font-size: 0.85rem;
}
.toolbar [aria-pressed='true'] {
  background: var(--color-primary);
  color: var(--color-on-primary);
}
select,
textarea {
  font: inherit;
  background: var(--color-surface);
  color: var(--color-text);
  border: 1px solid var(--color-border-strong);
  border-radius: 0.35rem;
  padding: 0.45rem;
}
textarea {
  display: block;
  width: 100%;
  box-sizing: border-box;
  margin: 0.35rem 0;
}
.project-note {
  white-space: pre-wrap;
}
.actions {
  display: flex;
  align-items: flex-start;
  gap: 0.55rem;
  flex-wrap: wrap;
}
.history {
  grid-column: 1 / -1;
  border-top: 1px solid var(--color-border);
  padding-top: 0.5rem;
}
.revisions li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.4rem 0;
}
button {
  padding: 0.45rem 0.7rem;
  border: 1px solid var(--color-primary);
  border-radius: 0.4rem;
  background: var(--color-surface);
  color: var(--color-primary);
  cursor: pointer;
  font: inherit;
}
button.primary {
  background: var(--color-primary);
  color: var(--color-on-primary);
  font-weight: 600;
}
button.quiet {
  border-color: var(--color-border-strong);
  color: var(--color-text);
}
button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}
@media (max-width: 40rem) {
  .project-list > li {
    grid-template-columns: 1fr;
  }
}
</style>
