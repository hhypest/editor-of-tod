<script setup lang="ts">
import HelpLink from './HelpLink.vue'
import type { SchemeDetailsDraft } from '../domain/edit-details'
import { formatPhone, PHONE_PLACEHOLDER } from '../domain/title-block'
const props = defineProps<{ locked?: boolean }>()
const titleBlock = defineModel<SchemeDetailsDraft['titleBlock']>({ required: true })
const emit = defineEmits<{ edited: [] }>()
function addResponsible(): void {
  if (props.locked || titleBlock.value.responsible.length >= 2) return
  const [first] = titleBlock.value.responsible
  if (!first) return
  titleBlock.value.responsible = [first, { position: '', name: '', phone: '' }]
  emit('edited')
}

function removeResponsible(): void {
  if (props.locked || titleBlock.value.responsible.length < 2) return
  const [first] = titleBlock.value.responsible
  if (first) titleBlock.value.responsible = [first]
  emit('edited')
}

/** Маска телефона применяется при наборе: цифры раскладываются в +7 (XXX) XXX-XX-XX. */
function onPhoneInput(index: number, event: Event): void {
  const input = event.target as HTMLInputElement
  const person = titleBlock.value.responsible[index]
  if (!person) return
  person.phone = formatPhone(input.value)
  input.value = person.phone
}
</script>
<template>
  <fieldset :disabled="locked">
    <legend>Реквизиты листа</legend>
    <HelpLink section="stage-review" />
    <h3>Разработчик</h3>
    <div class="fields">
      <label
        >Организация
        <input
          v-model="titleBlock.developer.organization"
          data-field="titleBlock.developer.organization"
          type="text"
      /></label>
      <label
        >Должность
        <input
          v-model="titleBlock.developer.position"
          data-field="titleBlock.developer.position"
          type="text"
      /></label>
      <label
        >ФИО
        <input
          v-model="titleBlock.developer.name"
          data-field="titleBlock.developer.name"
          type="text"
      /></label>
      <label
        >Дата
        <input
          v-model="titleBlock.developer.date"
          data-field="titleBlock.developer.date"
          type="text"
      /></label>
    </div>
    <h3>Работы</h3>
    <div class="fields">
      <label
        >Организация
        <input
          v-model="titleBlock.work.organization"
          data-field="titleBlock.work.organization"
          type="text"
      /></label>
      <label
        >Описание
        <input
          v-model="titleBlock.work.description"
          data-field="titleBlock.work.description"
          type="text"
      /></label>
      <label
        >Период
        <input v-model="titleBlock.work.period" data-field="titleBlock.work.period" type="text"
      /></label>
    </div>
    <h3>Ответственные за проведение работ</h3>
    <p class="hint">
      Первый ответственный обязателен, второй — по необходимости. Телефон вводится цифрами, маска
      {{ PHONE_PLACEHOLDER }} подставляется сама.
    </p>
    <div
      v-for="(person, index) in titleBlock.responsible"
      :key="index"
      class="fields responsible"
      role="group"
      :aria-label="`Ответственный ${index + 1}`"
    >
      <label
        >Должность ответственного {{ index + 1 }}
        <input
          v-model="person.position"
          :data-field="`titleBlock.responsible.${index}.position`"
          type="text"
      /></label>
      <label
        >ФИО ответственного {{ index + 1 }}
        <input
          v-model="person.name"
          :data-field="`titleBlock.responsible.${index}.name`"
          type="text"
      /></label>
      <label
        >Телефон ответственного {{ index + 1 }}
        <input
          :value="person.phone"
          :data-field="`titleBlock.responsible.${index}.phone`"
          type="tel"
          inputmode="tel"
          autocomplete="off"
          :placeholder="PHONE_PLACEHOLDER"
          maxlength="18"
          @input="onPhoneInput(index, $event)"
      /></label>
    </div>
    <div class="actions">
      <button v-if="titleBlock.responsible.length < 2" type="button" @click="addResponsible">
        Добавить второго ответственного
      </button>
      <button v-else type="button" @click="removeResponsible">Убрать второго ответственного</button>
    </div>
    <h3>Утверждает владелец автомобильной дороги</h3>
    <div class="fields">
      <label
        >Должность
        <input
          v-model="titleBlock.approver.position"
          data-field="titleBlock.approver.position"
          type="text"
      /></label>
      <label
        >Владелец дороги / организация
        <input
          v-model="titleBlock.approver.organization"
          data-field="titleBlock.approver.organization"
          type="text"
      /></label>
      <label
        >ФИО
        <input v-model="titleBlock.approver.name" data-field="titleBlock.approver.name" type="text"
      /></label>
    </div>
    <h3>Согласовывает Госавтоинспекция</h3>
    <div class="fields">
      <label
        >Должность и подразделение
        <input
          v-model="titleBlock.agreement.position"
          data-field="titleBlock.agreement.position"
          type="text"
      /></label>
      <label
        >ФИО
        <input
          v-model="titleBlock.agreement.name"
          data-field="titleBlock.agreement.name"
          type="text"
      /></label>
      <label
        >Год
        <input
          v-model="titleBlock.agreement.year"
          data-field="titleBlock.agreement.year"
          type="text"
      /></label>
    </div>
  </fieldset>
</template>
<style scoped src="../styles/scheme-details-fields.css" />
<style scoped>
.fields.responsible {
  margin-bottom: 0.8rem;
}
</style>
