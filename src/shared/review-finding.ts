export type ReviewFinding = {
  id: string
  kind: 'fill' | 'verify'
  title: string
  detail: string
  /** Semantic path in the project data; presentation decides where to navigate. */
  path: string
  /**
   * Данные, которые проверяет составитель в пункте «Проверить вручную». Не показываются, но
   * входят в отпечаток отметки: после их изменения отметка «Проверено» перестаёт действовать.
   */
  basis?: string
  /** Почему пункт пока нельзя отметить «Проверено» (например, PNG знаков не закреплены). */
  markBlocked?: string
}
