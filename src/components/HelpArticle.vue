<script setup lang="ts">
import { splitLabels, type HelpSection } from '../help/help-content'
import AboutProgram from './AboutProgram.vue'
defineProps<{ section: HelpSection }>()
</script>
<template>
  <article class="help-section" :data-help="section.id">
    <h2>{{ section.title }}</h2>
    <template v-for="(block, index) in section.blocks" :key="index">
      <p v-if="'p' in block">
        <template v-for="(part, i) in splitLabels(block.p)" :key="i">
          <span v-if="part.label" class="ui">{{ part.text }}</span><template v-else>{{
            part.text
          }}</template>
        </template>
      </p>
      <ol v-else-if="'steps' in block">
        <li v-for="(item, i) in block.steps" :key="i">
          <template v-for="(part, j) in splitLabels(item)" :key="j">
            <span v-if="part.label" class="ui">{{ part.text }}</span><template v-else>{{
              part.text
            }}</template>
          </template>
        </li>
      </ol>
      <ul v-else-if="'list' in block">
        <li v-for="(item, i) in block.list" :key="i">
          <template v-for="(part, j) in splitLabels(item)" :key="j">
            <span v-if="part.label" class="ui">{{ part.text }}</span><template v-else>{{
              part.text
            }}</template>
          </template>
        </li>
      </ul>
      <p v-else-if="'note' in block" class="note">
        <template v-for="(part, i) in splitLabels(block.note)" :key="i">
          <span v-if="part.label" class="ui">{{ part.text }}</span><template v-else>{{
            part.text
          }}</template>
        </template>
      </p>
      <p v-else-if="'warn' in block" class="warn">
        <template v-for="(part, i) in splitLabels(block.warn)" :key="i">
          <span v-if="part.label" class="ui">{{ part.text }}</span><template v-else>{{
            part.text
          }}</template>
        </template>
      </p>
      <div v-else-if="'table' in block" class="table-wrap">
        <table>
          <thead>
            <tr>
              <th v-for="cell in block.table.head" :key="cell">{{ cell }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, i) in block.table.rows" :key="i">
              <td v-for="(cell, j) in row" :key="j">
                <template v-for="(part, k) in splitLabels(cell)" :key="k">
                  <span v-if="part.label" class="ui">{{ part.text }}</span><template v-else>{{
                    part.text
                  }}</template>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <dl v-else-if="'terms' in block">
        <template v-for="[term, meaning] in block.terms" :key="term">
          <dt>{{ term }}</dt>
          <dd>{{ meaning }}</dd>
        </template>
      </dl>
    </template>
    <AboutProgram v-if="section.id === 'about'" />
  </article>
</template>
<style scoped>
.help-section {
  scroll-margin-top: 1rem;
  padding: 1.2rem 1.5rem;
  border: 1px solid var(--color-border);
  border-radius: 0.6rem;
  background: var(--color-surface);
  line-height: 1.55;
}
.help-section.current {
  border-color: var(--color-primary);
}
.help-section h2 {
  margin-top: 0;
  font-size: 1.25rem;
}
.help-section li {
  margin: 0.35rem 0;
}
.ui {
  padding: 0 0.3rem;
  border: 1px solid var(--color-border);
  border-radius: 0.25rem;
  background: var(--color-surface-muted);
  font-weight: 600;
  white-space: nowrap;
}
.note,
.warn {
  padding: 0.6rem 0.8rem;
  border-left: 3px solid var(--color-primary);
  background: var(--color-primary-surface);
}
.warn {
  border-color: var(--color-warning-text);
  background: var(--color-warning-surface);
}
.table-wrap {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
}
th,
td {
  padding: 0.4rem 0.5rem;
  border-bottom: 1px solid var(--color-border);
  text-align: left;
  vertical-align: top;
}
th {
  background: var(--color-surface-muted);
}
dl {
  display: grid;
  grid-template-columns: fit-content(40%) minmax(0, 1fr);
  gap: 0.4rem 1rem;
}
dt {
  font-weight: 600;
}
dd {
  margin: 0;
}
@media (max-width: 900px) {
  .ui {
    white-space: normal;
  }
}
</style>
