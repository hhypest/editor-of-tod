import { PlacementEditError, type PlacementDraft } from '../domain/edit-placements'
import { signImageCode, drawableWithoutImage } from '../domain/sign-code'

/** Both palette gestures and typed codes use the active local catalog for edits. */
export function checkPlacementSigns(draft: PlacementDraft, activeCodes: ReadonlySet<string>) {
  if (draft.kind !== 'sign-post') return
  const codes = draft.signCodes
    .split(/[,;\n]/)
    .map((code) => code.trim())
    .filter(Boolean)
  if (
    !activeCodes.size ||
    codes.some(
      (code) => !activeCodes.has(signImageCode(code, activeCodes)) && !drawableWithoutImage(code),
    )
  )
    throw new PlacementEditError(
      'Выберите только коды из локального каталога знаков.',
      'placement.signCodes',
    )
}
