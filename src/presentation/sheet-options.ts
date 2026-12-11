import type { SignSize, SheetOptions } from '../domain/sheet'

export function sheetOptions(
  signSizes: ReadonlyMap<string, SignSize>,
  catalog: { documentCode: string; edition: string } | null,
  localRevision: number | null,
  modifiedSinceLocalSave: boolean,
): SheetOptions {
  const revisionLabel =
    localRevision === null
      ? 'Проект ещё не сохранён на этом компьютере.'
      : modifiedSinceLocalSave
        ? `Проект изменён после версии № ${localRevision}.`
        : `Версия проекта № ${localRevision}.`
  return {
    signSizes,
    revisionLabel,
    catalogLabel: catalog
      ? `Знаки: PNG локального каталога · ${catalog.documentCode}, версия ${catalog.edition}.`
      : 'Знаки: версия каталога не указана.',
  }
}
