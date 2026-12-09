<script setup lang="ts">
import { ref, useId } from 'vue'
import { SHEET_WIDTH, SHEET_HEIGHT, type SheetDrawing } from '../domain/sheet'
import SheetNodes from './SheetNodes.vue'
defineProps<{ drawing: SheetDrawing; release: boolean; signUrl: (code: string) => string | null }>()
const emit = defineEmits<{ imageError: [code: string] }>()
const paper = ref<SVGSVGElement | null>(null)
const prefix = `sheet-${useId()}`
defineExpose({ paper })
</script>
<template>
  <svg
    ref="paper"
    class="sheet-paper"
    xmlns="http://www.w3.org/2000/svg"
    :viewBox="`0 0 ${SHEET_WIDTH} ${SHEET_HEIGHT}`"
    font-family="Arial, Helvetica, sans-serif"
    role="img"
    :aria-label="release ? 'Выпускной лист схемы' : 'Черновой лист схемы'"
  >
    <defs>
      <pattern
        :id="`${prefix}-hatch`"
        width="9"
        height="9"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(-45)"
      >
        <rect width="9" height="9" fill="#fff" />
        <line x1="0" y1="0" x2="0" y2="9" stroke="#222" stroke-width="1.3" />
      </pattern>
      <marker
        :id="`${prefix}-arrow`"
        viewBox="0 0 10 10"
        refX="10"
        refY="5"
        markerWidth="9"
        markerHeight="6"
        orient="auto-start-reverse"
        markerUnits="userSpaceOnUse"
      >
        <path d="M0,0 L10,5 L0,10 z" fill="#000" />
      </marker>
      <symbol :id="`${prefix}-cone`" viewBox="0 0 30 34">
        <path d="M11 2 L19 2 L27 28 L3 28 Z" fill="#e4032e" />
        <path d="M9.2 11 L20.8 11 L22.6 17 L7.4 17 Z" fill="#fff" />
        <rect x="1" y="28" width="28" height="5" fill="#333" />
      </symbol>
      <symbol :id="`${prefix}-reg`" viewBox="0 0 60 80">
        <circle cx="24" cy="10" r="7" fill="#222" />
        <path
          d="M14 20 Q24 16 34 20 L36 50 L12 50 Z"
          fill="#ff7a00"
          stroke="#222"
          stroke-width="1.5"
        />
        <rect x="15" y="30" width="18" height="3" fill="#e6e6e6" />
        <rect x="15" y="38" width="18" height="3" fill="#e6e6e6" />
        <path d="M14 50 L12 76 L19 76 L23 54 L27 76 L34 76 L34 50 Z" fill="#222" />
        <path d="M34 24 L48 32" stroke="#222" stroke-width="4" stroke-linecap="round" />
        <circle cx="54" cy="35" r="5.5" fill="#e30613" stroke="#fff" stroke-width="1.5" />
        <path d="M14 24 L8 44" stroke="#222" stroke-width="4" stroke-linecap="round" />
      </symbol>
      <symbol :id="`${prefix}-truck`" viewBox="0 0 120 50">
        <rect x="4" y="10" width="72" height="28" fill="#f28c00" stroke="#222" stroke-width="2" />
        <rect
          x="76"
          y="16"
          width="30"
          height="22"
          rx="3"
          fill="#f28c00"
          stroke="#222"
          stroke-width="2"
        />
        <rect x="84" y="20" width="16" height="9" fill="#bfe0f5" stroke="#222" />
        <rect x="30" y="4" width="14" height="6" fill="#ffd200" stroke="#222" />
        <circle cx="22" cy="40" r="7" fill="#222" />
        <circle cx="90" cy="40" r="7" fill="#222" />
      </symbol>
    </defs>
    <rect :width="SHEET_WIDTH" :height="SHEET_HEIGHT" fill="#fff" />
    <SheetNodes
      :nodes="drawing.nodes"
      :sign-url="signUrl"
      :prefix="prefix"
      @image-error="emit('imageError', $event)"
    />
  </svg>
</template>
