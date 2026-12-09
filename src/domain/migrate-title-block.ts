import type { TitleBlock } from './model.ts'
import { responsibleFromLegacy } from './title-block.ts'

/** Реквизиты v1–v5 → v6: строки ответственных разбираются на должность, ФИО и телефон. */
export function upgradeTitleBlock(
  previous: Omit<TitleBlock, 'responsible' | 'developer'> & {
    developer: Omit<TitleBlock['developer'], 'position'>
    responsible: [string, string]
  },
): TitleBlock {
  return {
    developer: { ...previous.developer, position: '' },
    work: { ...previous.work },
    responsible: responsibleFromLegacy(previous.responsible[0], previous.responsible[1]),
    approver: { ...previous.approver },
    agreement: { ...previous.agreement },
  }
}
