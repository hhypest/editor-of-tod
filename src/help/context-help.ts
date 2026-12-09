import type { InjectionKey } from 'vue'
import { helpSections } from './help-content'

export function findHelpSection(id: string) {
  return helpSections.find((section) => section.id === id)
}

export const openBlockHelp: InjectionKey<(section: string, trigger: HTMLElement) => void> =
  Symbol('openBlockHelp')
