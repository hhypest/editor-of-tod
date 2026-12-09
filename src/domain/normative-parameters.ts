/**
 * Нормативные параметры, которые использует программа. Каждый привязан к документу и пункту;
 * программа находит пункт в PDF библиотеки, предлагает значение из текста, а составитель
 * подтверждает его. Подтверждённое значение действует для текущей редакции документа. После
 * смены редакции программа сравнивает фрагмент пункта и просит подтвердить заново.
 * Пока значение не подтверждено, расчёты используют значения прототипа и помечают это.
 */

export type ParameterSource =
  | { kind: 'clause'; documentCode: string; clause: string }
  | { kind: 'table'; documentCode: string; table: string; clause: string }
  /**
   * Решение составителя или проекта без пункта документа: основание записывается при
   * подтверждении. `label` — как называть источник в подсказках и на листе.
   */
  | { kind: 'decision'; label?: string }

export type NumberParameter = {
  id: string
  title: string
  unit: string
  usedIn: string
  source: ParameterSource
  type: 'number'
  /** Значение прототипа до подтверждения; null — без подтверждения не используется. */
  fallback: number | null
  min: number
  max: number
  /** Выражение, находящее значение во фрагменте пункта (первая группа). */
  pattern?: RegExp
}

export type TableParameter = {
  id: string
  title: string
  unit: string
  usedIn: string
  source: ParameterSource
  type: 'table'
  /** Строки таблицы: ключ → значение; подписи ключей и значений. */
  keyLabel: string
  valueLabel: string
  fallback: Record<string, string>
  /** Строка таблицы в тексте: ключ и значение (первые две группы). */
  rowPattern?: RegExp
  /**
   * Строки, без которых таблица не действует: по их подписям расчёты берут числа. Подтверждение
   * без такой строки (записанное до проверки строк или с переименованной строкой) не действует.
   */
  requiredRows?: readonly string[]
  /** Допустимые значения ячеек. */
  valuePattern: RegExp
}

export type ParameterDefinition = NumberParameter | TableParameter

export const ODM = 'ОДМ 218.6.019'
export const GOST_RULES = 'ГОСТ Р 52289'
export const GOST_WORKS = 'ГОСТ Р 58350'

/** Условия п. 10.3 ПДД, а не таблица из текста Правил. Полноту строк сверяет составитель. */
export const PDD_OUTSIDE_SPEED_KEYS = {
  lightOrdinary: 'Мотоциклы, легковые, грузовые до 3,5 т: остальные дороги',
  lightMotorway: 'Мотоциклы, легковые, грузовые до 3,5 т: автомагистраль',
  heavyOrdinary: 'Грузовые свыше 3,5 т, легковые с прицепом: остальные дороги',
  heavyMotorway: 'Грузовые свыше 3,5 т, легковые с прицепом: автомагистраль',
  busSeated: 'Автобусы: только сидящие пассажиры, места с ремнями',
  busOther: 'Другие автобусы',
  children: 'Автобусы: организованная перевозка групп детей',
  peopleTruck: 'Грузовые: перевозка людей в кузове',
} as const

export const WORK_TRAFFIC_KEYS = {
  signsLength: 'Протяжённость участка для знаков, менее, м',
  signsHourly: 'Интенсивность для знаков, менее, авт/ч',
  alternateLength: 'Наибольшая протяжённость участка со светофором, м',
  alternateHourly: 'Наибольшая интенсивность на коротком участке, авт/ч',
} as const

/** Строки таблиц расстояний по умолчанию → поля проекта (подписи видит составитель). */
export const OUTSIDE_DISTANCE_KEYS = {
  d300: 'Знак 1.25 «Дорожные работы»',
  d250: 'Первая ступень 3.24 и знак 3.20',
  d150: 'Вторая ступень 3.24 и сужение 1.20',
  d50: 'Знак скорости в зоне работ 3.24',
} as const
export const SETTLEMENT_DISTANCE_KEYS = {
  n100: 'Знак 1.25 и ступени 3.24',
  n50: 'Знак скорости в зоне работ 3.24 и сужение 1.20',
} as const
export const WARNING_RANGE_KEYS = {
  out: 'Вне населённого пункта',
  in: 'В населённом пункте',
} as const

/** Строки таблицы наибольшего числа табличек под одним знаком (ГОСТ Р 52289, п. 5.9.1). */
export const PLATE_LIMIT_KEYS = {
  general: 'С одним знаком',
  temporaryOutside: 'С временным знаком вне населённых пунктов',
} as const

export const parameterDefinitions: readonly ParameterDefinition[] = [
  {
    id: 'gost-short-term-hours',
    title: 'Наибольшая продолжительность краткосрочных работ',
    unit: 'ч',
    usedIn: 'Применимость Б.33/Б.34 и замена светофора регулировщиками; один день переведён в часы',
    source: { kind: 'clause', documentCode: GOST_WORKS, clause: '3.5' },
    type: 'number',
    fallback: 24,
    min: 1,
    max: 24,
  },
  {
    id: 'gost-work-traffic',
    title: 'Условия поочерёдного пропуска в местах работ',
    unit: '',
    usedIn:
      'Подсказка и проверка применимости знаков и регулировщиков; строки таблицы проверяются вручную с учётом сносок',
    source: {
      kind: 'table',
      documentCode: GOST_WORKS,
      table: 'Д.1',
      clause: 'п. 6.1.3, таблица Д.1 и сноски',
    },
    type: 'table',
    keyLabel: 'Условие',
    valueLabel: 'Граница',
    fallback: {
      [WORK_TRAFFIC_KEYS.signsLength]: '50',
      [WORK_TRAFFIC_KEYS.signsHourly]: '250',
      [WORK_TRAFFIC_KEYS.alternateLength]: '300',
      [WORK_TRAFFIC_KEYS.alternateHourly]: '500',
    },
    requiredRows: Object.values(WORK_TRAFFIC_KEYS),
    valuePattern: /^\d{1,4}$/,
  },
  {
    id: 'odm-signs-hourly',
    title: 'Интенсивность, до которой встречный разъезд регулируют знаками 2.6 и 2.7',
    unit: 'авт/ч',
    usedIn: 'Подсказка способа пропуска Б.34; сборка шаблона со знаками 2.6/2.7',
    source: { kind: 'clause', documentCode: ODM, clause: '6.4.4' },
    type: 'number',
    fallback: 250,
    min: 1,
    max: 5_000,
    pattern: /интенсивностью движения менее (\d+) авт/u,
  },
  {
    id: 'odm-signs-length',
    title: 'Протяжённость участка работ, до которой допускаются знаки 2.6 и 2.7',
    unit: 'м',
    usedIn: 'Подсказка способа пропуска Б.34',
    source: { kind: 'clause', documentCode: ODM, clause: '6.4.4' },
    type: 'number',
    fallback: 50,
    min: 1,
    max: 1_000,
    pattern: /протяженностью менее (\d+) м/u,
  },
  {
    id: 'odm-alternate-hourly',
    title: 'Верхняя граница интенсивности при поочерёдном пропуске по одной полосе',
    unit: 'авт/ч',
    usedIn: 'Предупреждение подсказки способа пропуска',
    source: { kind: 'clause', documentCode: ODM, clause: '6.4.2' },
    type: 'number',
    fallback: 500,
    min: 1,
    max: 5_000,
    pattern: /интенсивности движения от \d+ до (\d+) авт/u,
  },
  {
    id: 'odm-signs-taper',
    title: 'Длина отгона при регулировании знаками 2.6 и 2.7',
    unit: 'м',
    usedIn: 'Подсказка способа пропуска; сборка шаблона со знаками 2.6/2.7',
    source: {
      kind: 'table',
      documentCode: GOST_WORKS,
      table: 'И.1',
      clause: 'таблица И.1, примечание 3',
    },
    type: 'number',
    fallback: 15,
    min: 1,
    max: 200,
    pattern: /(\d+) м(?:\s*-\s*с помощью| при регулировании с помощью) знаков 2\.6/u,
  },
  {
    id: 'odm-regulator-distance',
    title: 'Расстояние от регулировщика до начала рабочей зоны',
    unit: 'м',
    usedIn: 'Подсказка способа пропуска (один или два регулировщика)',
    source: { kind: 'table', documentCode: ODM, table: '5', clause: 'таблица 5' },
    type: 'table',
    keyLabel: 'Скорость на рабочем участке, км/ч',
    valueLabel: 'Расстояние, м',
    fallback: { '30': '10', '40': '15', '50': '30', '60': '45', '70': '65', '80': '85' },
    rowPattern: /^(\d{2,3}) (\d{1,3})$/u,
    valuePattern: /^\d{1,4}$/,
  },
  {
    id: 'gost-speed-step',
    title: 'Наибольший шаг ступенчатого ограничения скорости знаками 3.24',
    unit: 'км/ч',
    usedIn: 'Ступени скорости в населённом пункте при сборке шаблона',
    source: { kind: 'clause', documentCode: GOST_RULES, clause: '5.4.22' },
    type: 'number',
    fallback: 20,
    min: 5,
    max: 60,
    pattern: /с шагом не более (\d+) км\/ч/u,
  },
  {
    id: 'gost-speed-step-interval',
    title: 'Расстояние между последовательными знаками 3.24 при ступенчатом ограничении скорости',
    unit: 'м',
    usedIn:
      'Предупреждение об интервале между ступенями 3.24 вне диапазона. ГОСТ Р 58350-2019, п. 6.1.4.3, своих интервалов не задаёт и отсылает к ГОСТ Р 52289; таблица Е.3 ГОСТ Р 58350 задаёт только скорости по этапам, интервалов не содержит (сверено при приёмке 15.10.2026, issue #96)',
    source: { kind: 'clause', documentCode: GOST_RULES, clause: '5.4.22' },
    type: 'table',
    keyLabel: 'Местоположение',
    valueLabel: 'Диапазон, м',
    fallback: {
      [WARNING_RANGE_KEYS.out]: '100–150',
      [WARNING_RANGE_KEYS.in]: '50–100',
    },
    requiredRows: Object.values(WARNING_RANGE_KEYS),
    valuePattern: /^\d{1,4}\s*[–-]\s*\d{1,4}$/,
  },
  {
    id: 'gost-plate-limit',
    title: 'Наибольшее число табличек под одним знаком',
    unit: 'шт.',
    usedIn: 'Предупреждение о числе табличек под знаком на стойке',
    source: { kind: 'clause', documentCode: GOST_RULES, clause: '5.9.1' },
    type: 'table',
    keyLabel: 'Знак',
    valueLabel: 'Табличек, не более',
    fallback: {
      [PLATE_LIMIT_KEYS.general]: '2',
      [PLATE_LIMIT_KEYS.temporaryOutside]: '1',
    },
    requiredRows: Object.values(PLATE_LIMIT_KEYS),
    valuePattern: /^[1-9]$/,
  },
  {
    id: 'gost-sign-typesize',
    title: 'Типоразмер знаков вне населённых пунктов',
    unit: '',
    usedIn: 'Подсказка типоразмера знаков по категории дороги из ПУ-66',
    source: { kind: 'table', documentCode: GOST_RULES, table: '1', clause: 'п. 5.1.16, таблица 1' },
    type: 'table',
    keyLabel: 'Дорога',
    valueLabel: 'Типоразмер',
    fallback: {
      'одна полоса': 'I',
      'две и три полосы': 'II',
      'четыре и более полос': 'III',
      'работы на дорогах IА и IБ категории': 'IV',
    },
    valuePattern: /^(I|II|III|IV)$/,
  },
  {
    id: 'pdd-speed-settlement',
    title: 'Разрешённая скорость в населённом пункте (значение по умолчанию на подходе)',
    unit: 'км/ч',
    usedIn: 'Подстановка разрешённой скорости на подходе и ступеней 3.24 в населённом пункте',
    source: { kind: 'clause', documentCode: 'ПДД', clause: '10.2' },
    type: 'number',
    fallback: 60,
    min: 5,
    max: 130,
    pattern:
      /в населенных пунктах разрешается движение транспортных средств со скоростью не более (\d+) км/u,
  },
  {
    id: 'pdd-speed-outside',
    title: 'Скорость легковых, мотоциклов и грузовых до 3,5 т на остальных дорогах',
    unit: 'км/ч',
    usedIn:
      'Предварительная подстановка на подходе вне населённого пункта только для указанных ТС; применимость проверяется отдельно',
    source: { kind: 'clause', documentCode: 'ПДД', clause: '10.3' },
    type: 'number',
    fallback: 90,
    min: 5,
    max: 130,
    pattern:
      /мотоциклам,\s*легковым автомобилям и грузовым автомобилям[^;]*?на остальных дорогах-не более (\d+) км\/ч/u,
  },
  {
    id: 'pdd-speed-outside-conditions',
    title: 'Пределы скорости вне населённых пунктов по виду дороги и ТС',
    unit: 'км/ч',
    usedIn:
      'Справочник скорости; подстановка только по явному выбору условий. Для легковых на остальных дорогах используется отдельный параметр скорости, а не повторная строка таблицы',
    source: { kind: 'clause', documentCode: 'ПДД', clause: '10.3' },
    type: 'table',
    keyLabel: 'Условия п. 10.3',
    valueLabel: 'Предельная скорость, км/ч',
    fallback: {
      [PDD_OUTSIDE_SPEED_KEYS.lightOrdinary]: '90',
      [PDD_OUTSIDE_SPEED_KEYS.lightMotorway]: '110',
      [PDD_OUTSIDE_SPEED_KEYS.heavyOrdinary]: '70',
      [PDD_OUTSIDE_SPEED_KEYS.heavyMotorway]: '90',
      [PDD_OUTSIDE_SPEED_KEYS.busSeated]: '90',
      [PDD_OUTSIDE_SPEED_KEYS.busOther]: '70',
      [PDD_OUTSIDE_SPEED_KEYS.children]: '60',
      [PDD_OUTSIDE_SPEED_KEYS.peopleTruck]: '60',
    },
    requiredRows: Object.values(PDD_OUTSIDE_SPEED_KEYS),
    valuePattern: /^(?:[1-9]\d?|1[0-2]\d|130)$/,
  },
  {
    id: 'pdd-speed-residential',
    title: 'Скорость в жилой, велосипедной зоне и на дворовой территории',
    unit: 'км/ч',
    usedIn: 'Справочник скорости по особым условиям п. 10.2',
    source: { kind: 'clause', documentCode: 'ПДД', clause: '10.2' },
    type: 'number',
    fallback: 20,
    min: 1,
    max: 130,
    pattern: /на дворовых территориях не более (\d+) км\/ч/u,
  },
  {
    id: 'pdd-speed-towing',
    title: 'Скорость при буксировке механического транспортного средства',
    unit: 'км/ч',
    usedIn: 'Справочник скорости; буксировка ТС отличается от прицепа',
    source: { kind: 'clause', documentCode: 'ПДД', clause: '10.4' },
    type: 'number',
    fallback: 50,
    min: 1,
    max: 130,
    pattern: /буксирующим механические транспортные средства[^.]*?не более (\d+) км\/ч/u,
  },
  {
    id: 'odm-zone-speed',
    title: 'Скорость в зоне работ на рисунках Б.33 и Б.34 (значение по умолчанию)',
    unit: 'км/ч',
    usedIn: 'Подстановка скорости в зоне работ (последняя ступень 3.24)',
    source: { kind: 'table', documentCode: ODM, table: 'Б.33', clause: 'рисунки Б.33 и Б.34' },
    type: 'number',
    fallback: 40,
    min: 5,
    max: 130,
  },
  {
    id: 'odm-b34-taper',
    title: 'Длина отвода на рисунке Б.34 при регулировщиках (значение по умолчанию)',
    unit: 'м',
    usedIn:
      'Предложение отвода при переходе Б.34 от знаков 2.6/2.7 к регулировщикам; сравнение размерной цепочки с рисунком Б.34',
    source: { kind: 'table', documentCode: ODM, table: 'Б.34', clause: 'рисунок Б.34' },
    type: 'number',
    fallback: 10,
    min: 1,
    max: 100,
  },
  {
    id: 'odm-sign-distances-outside',
    title: 'Расстояния от стоек до начала работ вне населённого пункта (значения по умолчанию)',
    unit: 'м',
    usedIn: 'Подстановка расстояний до знаков вне населённого пункта',
    source: { kind: 'table', documentCode: ODM, table: 'Б.33', clause: 'рисунки Б.33 и Б.34' },
    type: 'table',
    keyLabel: 'Стойка',
    valueLabel: 'Расстояние до начала работ, м',
    fallback: {
      [OUTSIDE_DISTANCE_KEYS.d300]: '300',
      [OUTSIDE_DISTANCE_KEYS.d250]: '250',
      [OUTSIDE_DISTANCE_KEYS.d150]: '150',
      [OUTSIDE_DISTANCE_KEYS.d50]: '50',
    },
    requiredRows: Object.values(OUTSIDE_DISTANCE_KEYS),
    valuePattern: /^\d{1,4}$/,
  },
  {
    id: 'gost-sign-distances-settlement',
    title:
      'Расстояния от стоек до начала работ в населённом пункте (значения по умолчанию в пределах п. 5.2.2)',
    unit: 'м',
    usedIn: 'Подстановка расстояний до знаков в населённом пункте',
    source: { kind: 'clause', documentCode: GOST_RULES, clause: '5.2.2' },
    type: 'table',
    keyLabel: 'Стойка',
    valueLabel: 'Расстояние до начала работ, м',
    fallback: {
      [SETTLEMENT_DISTANCE_KEYS.n100]: '100',
      [SETTLEMENT_DISTANCE_KEYS.n50]: '50',
    },
    requiredRows: Object.values(SETTLEMENT_DISTANCE_KEYS),
    valuePattern: /^\d{1,4}$/,
  },
  {
    id: 'gost-warning-distance',
    title: 'Диапазон расстояний от предупреждающего знака до начала опасного участка',
    unit: 'м',
    usedIn:
      'Предупреждение о расстоянии до знака 1.25 вне диапазона (иное расстояние указывают табличкой 8.1.1)',
    source: { kind: 'clause', documentCode: GOST_RULES, clause: '5.2.2' },
    type: 'table',
    keyLabel: 'Местоположение',
    valueLabel: 'Диапазон, м',
    fallback: {
      [WARNING_RANGE_KEYS.out]: '150–300',
      [WARNING_RANGE_KEYS.in]: '50–100',
    },
    requiredRows: Object.values(WARNING_RANGE_KEYS),
    valuePattern: /^\d{1,4}\s*[–-]\s*\d{1,4}$/,
  },
  {
    id: 'gost-single-warning-max-speed',
    title: 'Наибольшая скорость для особого случая одиночного знака 1.25',
    unit: 'км/ч',
    usedIn: 'Условие применения особого случая п. 5.2.27 при краткосрочных работах',
    source: { kind: 'clause', documentCode: GOST_RULES, clause: '5.2.27' },
    type: 'number',
    fallback: 40,
    min: 1,
    max: 130,
  },
  {
    id: 'gost-single-warning-distance',
    title: 'Расстояние до одиночного знака 1.25 при краткосрочных работах',
    unit: 'м',
    usedIn:
      'Особый случай п. 5.2.27: один знак 1.25 без таблички 8.1.1 на переносной опоре; предел скорости задаётся отдельным параметром, обычная расстановка не перестраивается',
    source: { kind: 'clause', documentCode: GOST_RULES, clause: '5.2.27' },
    type: 'table',
    keyLabel: 'Условие',
    valueLabel: 'Диапазон, м',
    fallback: {
      'Краткосрочные работы, одиночный знак 1.25': '10–15',
    },
    requiredRows: ['Краткосрочные работы, одиночный знак 1.25'],
    valuePattern: /^\d{1,4}\s*[–-]\s*\d{1,4}$/,
  },
  {
    id: 'project-b34-max-front',
    title: 'Наибольший фронт работ для схемы Б.34 (включительно)',
    unit: 'м',
    usedIn:
      'Выбор варианта по фронту работ: до значения включительно — Б.34, больше — Б.33. Число взято из рисунков ОДМ; их подписи («менее 30 м», «более 30 м») и размерные обозначения (max 30, min 30) расходятся, поэтому отнесение самой границы к Б.34 — решение проекта',
    source: {
      kind: 'decision',
      label: 'ОДМ 218.6.019-2016, рис. Б.33 и Б.34; граница относится к Б.34 по решению проекта',
    },
    type: 'number',
    fallback: 30,
    min: 1,
    max: 100,
  },
  {
    id: 'project-road-profile',
    title: 'Профиль автоматики примыканий и Т-перекрёстка',
    unit: 'м',
    usedIn:
      'Полный план П6; решения владельца 04.11.2026 и J1–J4; профиль проекта, не универсальная норма',
    source: {
      kind: 'decision',
      label:
        'Решения владельца #107 от 04.11.2026; J1–J4; применимость ГОСТ Р 52289-2019, пп. 5.2.3, 5.4.21–5.4.22 сверяется отдельно',
    },
    type: 'table',
    keyLabel: 'Параметр',
    valueLabel: 'м',
    fallback: {
      'Установка предупреждения от L0/E': '55',
      'Граница большого отступа': '30',
      'Большой отступ повтора': '10',
      'Малый отступ повтора': '5',
      'Шаг округления таблички': '5',
      'Минимум для повторного 1.25': '20',
      'Максимум для повторного 1.25 вне н.п.': '150',
      'Максимум для повторного 1.25 в н.п.': '50',
      'Отступ предупреждения tee': '5',
      'Минимум для переноса конца ограничений': '40',
    },
    requiredRows: [
      'Установка предупреждения от L0/E',
      'Граница большого отступа',
      'Большой отступ повтора',
      'Малый отступ повтора',
      'Шаг округления таблички',
      'Минимум для повторного 1.25',
      'Максимум для повторного 1.25 вне н.п.',
      'Максимум для повторного 1.25 в н.п.',
      'Отступ предупреждения tee',
      'Минимум для переноса конца ограничений',
    ],
    valuePattern: /^\d+(?:\.\d+)?$/,
  },
  {
    id: 'project-junction-range-out',
    title: 'Граница включения примыканий вне населённого пункта (включительно)',
    unit: 'м',
    usedIn:
      'Просмотр предупреждающей стойки для явно запрошенного примыкания; граница состава схемы, не универсальная нормативная дальность',
    source: { kind: 'decision', label: 'Решение владельца #107, Д2 от 01.11.2026' },
    type: 'number',
    fallback: 300,
    min: 0,
    max: 10000,
  },
  {
    id: 'project-junction-range-in',
    title: 'Граница включения примыканий в населённом пункте (включительно)',
    unit: 'м',
    usedIn:
      'Просмотр предупреждающей стойки для явно запрошенного примыкания; граница состава схемы, не универсальная нормативная дальность',
    source: { kind: 'decision', label: 'Решение владельца #107, Д2 от 01.11.2026' },
    type: 'number',
    fallback: 100,
    min: 0,
    max: 10000,
  },
  {
    id: 'project-front-limit',
    title: 'Наибольший фронт работ на железнодорожном переезде',
    unit: 'м',
    usedIn:
      'Предел фронта при создании и правке проекта, подсказка способа пропуска; число относится только к фронту работ — отгон и буфер не входят, дополнительно действует длина по п. 8 ПУ-66',
    source: { kind: 'decision', label: 'ОДМ 218.6.019-2016, рис. Б.33 и Б.34' },
    type: 'number',
    fallback: 45,
    min: 1,
    max: 200,
  },
  {
    id: 'peak-hour-share',
    title: 'Доля часа пик в суточной интенсивности (для данных ПУ-66)',
    unit: '',
    usedIn: 'Пересчёт суточной интенсивности ПУ-66 в часовую',
    source: { kind: 'decision' },
    type: 'number',
    fallback: null,
    min: 0.01,
    max: 1,
  },
]

export function parameterDefinition(id: string): ParameterDefinition | undefined {
  return parameterDefinitions.find((definition) => definition.id === id)
}
