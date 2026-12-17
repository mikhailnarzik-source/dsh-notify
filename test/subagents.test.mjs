// Настройка «Тосты о субагентах в открытом чате» и индикатор субагентов.
//
// Клиентская часть: настройка читается/сохраняется, при выключенной настройке
// плашка субагента подавлена в открытом родительском чате при фокусе, при
// включённой — показывается; чип «субагенты: N работают, M завершено» виден
// в шапке настроек.
//
// Host-часть: счётчик активных по turnStarts и завершённых накопительно,
// запись `subagents` в ленте, снимок в ответах ленты, state.json и settings.json.
//
//   node --test test/subagents.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply, FEED_PATH, SETTINGS_PATH } from '../index.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const SOURCE = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8')

/* --- Общий каркас для рендера без браузера -------------------------------- */

const createElement = (type, props, ...children) => ({ type, props: { ...(props ?? {}), children } })

const React = {
  createElement,
  Fragment: Symbol('Fragment'),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect: () => {},
  useLayoutEffect: () => {},
  useRef: (value) => ({ current: value }),
  useMemo: (fn) => fn(),
  useCallback: (fn) => fn,
  memo: (fn) => fn,
  useReducer: (_reducer, initial) => [initial, () => {}],
}

function render(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return null
  if (Array.isArray(node)) return node.map(render)
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (typeof node.type === 'function') return render(node.type(node.props))
  const raw = node.props?.children
  const list = raw === undefined ? [] : Array.isArray(raw) ? raw.flat(Infinity) : [raw]
  return { type: node.type, props: node.props ?? {}, children: list.map(render) }
}

function walk(node, visit) {
  if (node === null || node === undefined || typeof node !== 'object') return
  visit(node)
  for (const child of node.children ?? []) walk(child, visit)
}

function texts(node, found = []) {
  if (typeof node === 'string') {
    found.push(node)
    return found
  }
  if (node === null || node === undefined) return found
  if (Array.isArray(node)) {
    for (const item of node) texts(item, found)
    return found
  }
  for (const child of node.children ?? []) texts(child, found)
  return found
}

function find(node, predicate) {
  const found = []
  walk(node, (element) => {
    if (predicate(element)) found.push(element)
  })
  return found
}

/* --- Загрузка browser-части плагина --------------------------------------- */

function bootClient(storedSettings, seedStorage, fetchImpl) {
  let capturedModule
  const storage = new Map(seedStorage ?? [])
  const window = {
    __ModuleLoader__: { load: (mod) => { capturedModule = mod } },
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    navigator: { platform: 'Win32', userAgentData: { platform: 'Windows' } },
    fetch: fetchImpl ?? (() => Promise.resolve({ ok: false })),
    matchMedia: () => ({ matches: false }),
  }
  const document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillStyle: '#000000' }) }),
    addEventListener: () => {},
    removeEventListener: () => {},
    visibilityState: 'visible',
    documentElement: {},
    body: {},
    hasFocus: () => true,
  }
  if (storedSettings !== undefined) storage.set('dsh-notify:settings:v1', JSON.stringify(storedSettings))

  new Function('window', 'document', 'navigator', 'fetch', 'getComputedStyle', SOURCE)(
    window,
    document,
    globalThis.navigator,
    window.fetch,
    () => ({ getPropertyValue: () => '' }),
  )
  assert.ok(capturedModule !== undefined, 'bundle зарегистрировал модуль')

  const exportsObject = capturedModule.factory((name) => {
    if (name === 'react') return React
    throw new Error(`unexpected require(${name})`)
  })

  const registered = []
  const cleanups = []
  exportsObject.apply({
    locale: {
      bind: () => (key) => key,
      register: () => () => {},
      subscribe: () => () => {},
    },
    effect: (fn) => {
      const dispose = fn()
      if (typeof dispose !== 'function') throw new Error('effect returned no disposer')
      cleanups.push(dispose)
    },
    on: () => () => {},
    slots: {
      inject: (_name, fn) => fn(),
      register: (options, component) => {
        registered.push({ options, component })
        return () => {}
      },
    },
  })
  const controller = window.__dshNotifyController
  assert.ok(controller !== undefined, 'контроллер выставлен на window')

  return {
    registered,
    storage,
    document,
    controller,
    dispose() {
      for (const dispose of [...cleanups].reverse()) dispose()
    },
    settingsPage() {
      const section = registered.find((entry) => entry.options.name === 'settings.section')
      assert.ok(section !== undefined, 'раздел settings.section зарегистрирован')
      return render(createElement(section.component, { size: 16 }))
    },
  }
}

/** Запись о завершившемся субагенте, как её публикует host. */
function subagentDone(parentSessionId = 'parent-1') {
  return {
    kind: 'done',
    sessionId: 'agent-1',
    sessionTitle: 'Разведчик',
    reason: '',
    tool: '',
    question: '',
    message: '',
    durationMs: 12000,
    at: Date.now(),
    subagent: true,
    agentTitle: 'agent-1',
    parentTitle: 'Родитель',
    parentSessionId,
  }
}

/* --- Клиентские тесты ------------------------------------------------------ */

test('настройка subagentInChat: по умолчанию выключена, читается из localStorage', () => {
  const off = bootClient(undefined)
  try {
    assert.equal(off.controller.settings.get().subagentInChat, false)
  } finally {
    off.dispose()
  }
  const on = bootClient({ subagentInChat: true })
  try {
    assert.equal(on.controller.settings.get().subagentInChat, true)
  } finally {
    on.dispose()
  }
})

test('выключено: плашка субагента подавлена в открытом родительском чате при фокусе', () => {
  const scenario = bootClient(undefined)
  try {
    const c = scenario.controller
    c.setActiveSession('parent-1')
    scenario.document.hasFocus = () => true
    c.ingest(subagentDone())
    assert.equal(c.toasts.get().length, 0, 'плашка не показана')
    assert.equal(c.history.get().length, 1, 'событие осталось в истории')
  } finally {
    scenario.dispose()
  }
})

test('включено: плашка субагента показывается в открытом родительском чате', () => {
  const scenario = bootClient({ subagentInChat: true })
  try {
    const c = scenario.controller
    c.setActiveSession('parent-1')
    c.ingest(subagentDone())
    assert.equal(c.toasts.get().length, 1, 'плашка показана')
    assert.equal(c.toasts.get()[0].subagent, true)
    assert.equal(c.toasts.get()[0].parentSessionId, 'parent-1')
  } finally {
    scenario.dispose()
  }
})

test('выключено, но окно не в фокусе: подавления нет (канал карточки/плашки)', () => {
  const scenario = bootClient(undefined)
  try {
    const c = scenario.controller
    c.setActiveSession('parent-1')
    scenario.document.hasFocus = () => false
    c.ingest(subagentDone())
    assert.equal(c.toasts.get().length, 1, 'без фокуса плашка показывается')
  } finally {
    scenario.dispose()
  }
})

test('в чужом чате подавления нет и при выключенной настройке', () => {
  const scenario = bootClient(undefined)
  try {
    const c = scenario.controller
    c.setActiveSession('other-session')
    scenario.document.hasFocus = () => true
    c.ingest(subagentDone())
    assert.equal(c.toasts.get().length, 1, 'другая сессия — плашка видна')
  } finally {
    scenario.dispose()
  }
})

test('настройка «Постоянный чип субагентов» управляет плашкой', () => {
  assert.match(SOURCE, /subagentChip: true/, 'в DEFAULTS есть subagentChip: true')
  assert.match(SOURCE, /settings\.subagentChip !== false/, 'плашка в оверлее уважает настройку')
  assert.match(SOURCE, /edit\(\{ subagentChip: value \}\)/, 'тумблер пишет настройку')
  assert.match(SOURCE, /subagentChipLabel/, 'есть подпись тумблера')
  assert.match(SOURCE, /subagentChipHint/, 'есть подсказка тумблера')
  assert.match(SOURCE, /events: \['notifications', 'subagentInChat', 'subagentChip', 'subagentChipPlacement', 'system'\]/, 'группа событий сохраняет настройку')
})

/** Найти корневые чипы субагентов (у кнопки внутри класс с суффиксом -btn). */
function findChips(tree) {
  return find(tree, (element) => typeof element.props?.className === 'string'
    && element.props.className.split(' ').includes('dsh-ntf-subagents'))
}

/** Текст чипа без декоративной стрелки (она aria-hidden). */
function chipText(chip) {
  const labels = find(chip, (element) => typeof element.props?.className === 'string'
    && element.props.className.split(' ').includes('dsh-ntf-subagents-text'))
  const label = labels.find((element) => element.props['data-text'] === 'full') ?? labels[0]
  return texts(label).join('')
}

/** Отрисовать оверлей или док-чип из зарегистрированных слотов. */
function renderSlot(scenario, name, id) {
  const entry = scenario.registered.find((item) => item.options.name === name
    && (id === undefined || item.options.id === id))
  assert.ok(entry !== undefined, `слот ${name}${id === undefined ? '' : ` (${id})`} зарегистрирован`)
  return render(createElement(entry.component, {}))
}

test('чип субагентов по умолчанию живёт под полем ввода, а не в оверлее', () => {
  const scenario = bootClient(undefined)
  try {
    assert.equal(scenario.controller.settings.get().subagentChipPlacement, 'dock', 'по умолчанию — док')
    scenario.controller.ingest({ kind: 'subagents', active: 0, completed: 73, at: Date.now() })

    const overlay = renderSlot(scenario, 'shell.overlay')
    assert.equal(findChips(overlay).length, 0, 'в углу оверлея чипа нет — ничего не перекрывает')

    const dock = renderSlot(scenario, 'conversation.composer.dock', 'notify.subagent-chip')
    const chips = findChips(dock)
    assert.equal(chips.length, 1, 'чип отрисован в строке под полем ввода')
    assert.ok(chips[0].props.className.split(' ').includes('is-dock'), 'док-вариант помечен классом')
    assert.equal(chipText(chips[0]), 'subagents: 0 are working, 73 finished')
    assert.match(SOURCE, /\.dsh-ntf-subagents\.is-dock\{flex:0 0 auto;/, 'док-чип не сжимается и не режется посреди счётчика')
    assert.match(SOURCE, /\[data-composer-dock\]:has\(\.dsh-ntf-subagents\.is-dock\)\{flex-wrap:wrap;row-gap:2px\}/, 'на узком месте док переносит строку, а не режет текст')
    assert.equal(SOURCE.includes('container-type:inline-size'), false, 'чужая вёрстка не становится контейнером')
  } finally {
    scenario.dispose()
  }
})

test('настройка «Где показывать индикатор» переносит чип в угол экрана', () => {
  const scenario = bootClient({ subagentChipPlacement: 'corner' })
  try {
    assert.equal(scenario.controller.settings.get().subagentChipPlacement, 'corner')
    scenario.controller.ingest({ kind: 'subagents', active: 2, completed: 5, at: Date.now() })

    const overlay = renderSlot(scenario, 'shell.overlay')
    assert.equal(findChips(overlay).length, 1, 'в углу чип есть')
    const dock = renderSlot(scenario, 'conversation.composer.dock', 'notify.subagent-chip')
    assert.equal(findChips(dock).length, 0, 'в доке чипа нет')
  } finally {
    scenario.dispose()
  }
})

test('чип сворачивается кнопкой до счётчика и разворачивается обратно, выбор запоминается', () => {
  const scenario = bootClient(undefined)
  try {
    const c = scenario.controller
    c.ingest({ kind: 'subagents', active: 1, completed: 7, at: Date.now() })
    const before = findChips(renderSlot(scenario, 'conversation.composer.dock', 'notify.subagent-chip'))
    assert.equal(chipText(before[0]), 'subagents: 1 is working, 7 finished')
    const toggle = find(before[0], (element) => typeof element.props?.className === 'string'
      && element.props.className.split(' ').includes('dsh-ntf-subagents-fold'))[0]
    assert.ok(toggle !== undefined, 'внутри чипа есть кнопка сворачивания')
    assert.equal(toggle.props['aria-label'], 'Collapse')
    assert.match(toggle.props.title, /Collapse/)

    toggle.props.onClick()
    assert.equal(scenario.storage.get('dsh-notify:subagent-chip-collapsed:v1'), '1', 'свёрнутое состояние сохранено')

    // Новый запуск клиента с тем же хранилищем: чип остаётся свёрнутым.
    const reopened = bootClient(undefined, scenario.storage)
    try {
      reopened.controller.ingest({ kind: 'subagents', active: 1, completed: 7, at: Date.now() })
      const chip = findChips(renderSlot(reopened, 'conversation.composer.dock', 'notify.subagent-chip'))[0]
      assert.ok(chip.props.className.split(' ').includes('is-collapsed'), 'после перезапуска чип свёрнут')
      assert.equal(chipText(chip), 'subagents: 1 · 7', 'свёрнутый чип показывает только счётчик')
      const button = find(chip, (element) => typeof element.props?.className === 'string'
        && element.props.className.split(' ').includes('dsh-ntf-subagents-fold'))[0]
      assert.equal(button.props['aria-label'], 'Expand')
      assert.match(button.props.title, /Expand/)
      const main = find(chip, (element) => typeof element.props?.className === 'string'
        && element.props.className.split(' ').includes('dsh-ntf-subagents-btn'))[0]
      assert.equal(main.props['aria-label'], 'subagents: 1 is working, 7 finished — Subagent details', 'полный текст остаётся доступен')

      button.props.onClick()
      assert.equal(reopened.storage.get('dsh-notify:subagent-chip-collapsed:v1'), '0', 'повторный клик запоминает «развёрнуто»')
      const expanded = bootClient(undefined, reopened.storage)
      try {
        expanded.controller.ingest({ kind: 'subagents', active: 1, completed: 7, at: Date.now() })
        const back = findChips(renderSlot(expanded, 'conversation.composer.dock', 'notify.subagent-chip'))[0]
        assert.equal(chipText(back), 'subagents: 1 is working, 7 finished', 'чип развернулся обратно')
      } finally {
        expanded.dispose()
      }
    } finally {
      reopened.dispose()
    }
  } finally {
    scenario.dispose()
  }
})

/** Найти карточку субагентов в отрисованном дереве. */
function findPanel(tree) {
  return find(tree, (element) => element.props?.role === 'dialog' && element.props?.['aria-label'] === 'Subagents')
}

test('карточка субагентов: статусы, время, модель, вложенность, ошибка и свёртка готовых', () => {
  const scenario = bootClient(undefined)
  try {
    const c = scenario.controller
    const now = Date.now()
    c.ingest({
      kind: 'subagents',
      active: 2,
      completed: 5,
      runs: [
        { id: 'run-wait', name: 'Проверка тестов', depth: 1, status: 'running', waiting: true, startedAt: now - 125000, durationMs: 0, model: 'deepseek-chat', provider: 'deepseek' },
        { id: 'run-nested', name: 'Сбор логов', depth: 2, parentId: 'run-wait', status: 'running', waiting: false, startedAt: now - 5000, durationMs: 0, model: 'deepseek-reasoner', provider: 'deepseek' },
        { id: 'run-fail', name: 'Сверка отчёта', depth: 1, status: 'failed', startedAt: now - 60000, endedAt: now - 26000, durationMs: 34000, model: 'deepseek-chat', reason: 'error', message: 'Соединение закрыто' },
        { id: 'run-done-1', name: 'Разбор истории', depth: 1, status: 'done', startedAt: now - 90000, endedAt: now - 80000, durationMs: 10000, model: 'deepseek-chat' },
        { id: 'run-done-2', name: 'Проверка ссылок', depth: 1, status: 'done', startedAt: now - 50000, endedAt: now - 45000, durationMs: 5000, model: 'deepseek-chat' },
      ],
    })
    let dock = renderSlot(scenario, 'conversation.composer.dock', 'notify.subagent-chip')
    const chip = findChips(dock)[0]
    assert.equal(findPanel(dock).length, 0, 'до клика карточки нет')
    const main = find(chip, (element) => typeof element.props?.className === 'string'
      && element.props.className.split(' ').includes('dsh-ntf-subagents-btn'))[0]
    assert.equal(main.props['aria-haspopup'], 'dialog')
    assert.equal(main.props['aria-expanded'], 'false')

    main.props.onClick()
    assert.equal(c.subagentPanel.get().open, true, 'клик по тексту открывает карточку')
    dock = renderSlot(scenario, 'conversation.composer.dock', 'notify.subagent-chip')
    const panel = findPanel(dock)[0]
    assert.ok(panel !== undefined, 'карточка отрисована')
    const rows = find(panel, (element) => element.type === 'li' && typeof element.props?.className === 'string'
      && element.props.className.split(' ').includes('dsh-ntf-subagent'))
    assert.equal(rows.length, 3, 'видны две активные строки и упавшая; готовые свёрнуты')
    const waitingRow = rows.find(row => texts(row).join(' ').includes('Проверка тестов'))
    assert.ok(waitingRow.props.className.includes('is-waiting'), 'ожидающий подтверждения помечен')
    assert.ok(texts(waitingRow).join(' ').includes('waiting for approval'), 'статус «ждёт подтверждения»')
    assert.ok(texts(waitingRow).join(' ').includes('deepseek-chat'), 'модель видна')
    assert.match(texts(waitingRow).join(' '), /\d+ m/, 'время идущего запуска')
    const nestedRow = rows.find(row => texts(row).join(' ').includes('Сбор логов'))
    assert.ok(nestedRow.props.className.includes('is-nested'), 'вложенный запуск помечен')
    assert.ok(Number.parseInt(nestedRow.props.style.paddingLeft, 10) > 6, 'вложенный запуск с отступом')
    assert.ok(texts(nestedRow).join(' ').includes('nested'), 'подпись «вложенный»')
    const failedRow = rows.find(row => texts(row).join(' ').includes('Сверка отчёта'))
    assert.ok(failedRow.props.className.includes('is-failed'), 'упавший запуск помечен')
    const failedText = texts(failedRow).join(' ')
    assert.ok(failedText.includes('failed') && failedText.includes('error: Соединение закрыто'), 'причина ошибки видна')
    assert.ok(failedText.includes('34 s'), 'длительность завершённого запуска')

    const doneToggle = find(panel, (element) => typeof element.props?.className === 'string'
      && element.props.className.split(' ').includes('dsh-ntf-subagents-done-toggle'))[0]
    assert.equal(doneToggle.props['aria-expanded'], 'false')
    assert.ok(texts(doneToggle).join(' ').includes('5 done'), 'готовые свёрнуты в общий счётчик')
    doneToggle.props.onClick()
    assert.equal(c.subagentPanel.get().showDone, true)
    dock = renderSlot(scenario, 'conversation.composer.dock', 'notify.subagent-chip')
    const expandedPanel = findPanel(dock)[0]
    const expandedRows = find(expandedPanel, (element) => element.type === 'li' && typeof element.props?.className === 'string'
      && element.props.className.split(' ').includes('dsh-ntf-subagent'))
    assert.equal(expandedRows.length, 5, 'после разворота видны обе готовые строки')
    assert.ok(expandedRows.some(row => texts(row).join(' ').includes('Разбор истории')))
    assert.ok(expandedRows.some(row => texts(row).join(' ').includes('Проверка ссылок')))

    const action = find(expandedPanel, (element) => typeof element.props?.className === 'string'
      && element.props.className.split(' ').includes('dsh-ntf-subagents-pop-action'))[0]
    assert.equal(texts(action).join(''), 'Collapse to counter')
    action.props.onClick()
    assert.equal(scenario.storage.get('dsh-notify:subagent-chip-collapsed:v1'), '1', 'кнопка карточки сворачивает чип')

    const close = find(expandedPanel, (element) => typeof element.props?.className === 'string'
      && element.props.className.split(' ').includes('dsh-ntf-subagents-pop-close'))[0]
    close.props.onClick()
    assert.equal(c.subagentPanel.get().open, false, 'крестик закрывает карточку')
  } finally {
    scenario.dispose()
  }
})

test('карточка субагентов: без подробностей готовые показывают пояснение', () => {
  const scenario = bootClient(undefined)
  try {
    const c = scenario.controller
    c.ingest({ kind: 'subagents', active: 0, completed: 4, runs: [] })
    c.setSubagentPanel({ open: true, showDone: true })
    const dock = renderSlot(scenario, 'conversation.composer.dock', 'notify.subagent-chip')
    const panel = findPanel(dock)[0]
    assert.ok(panel !== undefined, 'карточка открыта')
    assert.ok(texts(panel).join(' ').includes('Details will appear after the next run'), 'пояснение вместо пустого списка')
    assert.ok(texts(panel).join(' ').includes('4 done'), 'счётчик готовых остаётся')
  } finally {
    scenario.dispose()
  }
})

test('в настройках есть выбор места индикатора: док или угол', () => {
  const scenario = bootClient(undefined)
  try {
    const page = scenario.settingsPage()
    const dock = find(page, (element) => element.type === 'button' && texts(element).join('') === 'Under the input')
    const corner = find(page, (element) => element.type === 'button' && texts(element).join('') === 'Screen corner')
    assert.equal(dock.length, 1, 'кнопка «под полем ввода» есть')
    assert.equal(corner.length, 1, 'кнопка «в углу экрана» есть')
    assert.ok(dock[0].props.className.includes('is-on'), 'по умолчанию выбрано «под полем ввода»')
    corner[0].props.onClick()
    scenario.controller.update({ subagentChipPlacement: 'corner' })
    const stored = JSON.parse(scenario.storage.get('dsh-notify:settings:v1'))
    assert.equal(stored.subagentChipPlacement, 'corner', 'выбор места сохраняется в настройках')
  } finally {
    scenario.dispose()
  }
})

test('«Сохранить» отправляет настройки в профиль, а не только в localStorage', () => {
  const posts = []
  const scenario = bootClient(undefined, undefined, (url, init) => {
    if (url === '/api/dsh-notify/settings' && init?.method === 'POST' && init.body !== '{}') {
      posts.push(JSON.parse(init.body).settings)
    }
    return Promise.resolve({ ok: false })
  })
  try {
    scenario.controller.update({ subagentChipPlacement: 'corner' })
    assert.equal(posts.length, 1, 'настройки ушли на хост')
    assert.equal(posts[0].subagentChipPlacement, 'corner', 'выбор места попал в профиль')
  } finally {
    scenario.dispose()
  }
})

test('запись subagents обновляет счётчик, чип виден в шапке настроек', () => {
  const scenario = bootClient(undefined)
  try {
    const c = scenario.controller
    c.ingest({ kind: 'subagents', active: 2, completed: 5, at: Date.now() })
    assert.deepEqual(c.subagentStats.get(), { active: 2, completed: 5 })

    const page = scenario.settingsPage()
    const chips = find(page, (element) => element.props.className === 'dsh-ntf-subagents')
    assert.equal(chips.length, 1, 'чип-индикатор в шапке')
    assert.equal(texts(chips[0]).join(''), 'subagents: 2 are working, 5 finished')

    c.ingest({ kind: 'subagents', active: 1, completed: 0, at: Date.now() })
    const chipOne = find(scenario.settingsPage(), (element) => element.props.className === 'dsh-ntf-subagents')[0]
    assert.equal(texts(chipOne).join(''), 'subagents: 1 is working, 0 finished')

    c.ingest({ kind: 'subagents', active: 0, completed: 0, at: Date.now() })
    assert.equal(find(scenario.settingsPage(), (element) => element.props.className === 'dsh-ntf-subagents').length, 0, 'при нулях чипа нет')
  } finally {
    scenario.dispose()
  }
})

test('переключатель в настройках: подпись, по умолчанию выключен, применяется «Сохранить»', () => {
  const scenario = bootClient(undefined)
  try {
    const page = scenario.settingsPage()
    assert.ok(texts(page).join(' ').includes('Subagent toasts in the open chat'), 'подпись настройки')
    const switches = find(page, (element) => element.type === 'button' && element.props['aria-label'] === 'Subagent toasts in the open chat')
    assert.equal(switches.length, 1, 'один переключатель')
    assert.ok(!switches[0].props.className.includes('is-on'), 'по умолчанию выключен')

    // Клик только правит черновик: без «Сохранить» настройка не применяется и не пишется.
    switches[0].props.onClick()
    assert.equal(scenario.controller.settings.get().subagentInChat, false, 'до «Сохранить» настройка не применена')
    assert.equal(scenario.storage.get('dsh-notify:settings:v1'), undefined, 'на диск раньше времени не пишется')

    // Сохранение группы «События» (то, что делает кнопка «Сохранить») применяет поле.
    scenario.controller.update({ subagentInChat: true })
    assert.equal(scenario.controller.settings.get().subagentInChat, true, 'после «Сохранить» настройка применена')
    const stored = JSON.parse(scenario.storage.get('dsh-notify:settings:v1'))
    assert.equal(stored.subagentInChat, true, 'настройка сохранена')
  } finally {
    scenario.dispose()
  }
})

/* --- Host-тесты ------------------------------------------------------------ */

/** Контекст плагина с поддельными сессиями и регистрацией маршрутов. */
function makeHostCtx(sessions) {
  const handlers = {}
  const routes = new Map()
  const cleanups = []
  const ctx = {
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') cleanups.push(dispose)
    },
    on(event, handler) {
      handlers[event] = handler
      return () => {}
    },
    get(name) {
      if (name === 'sessions') {
        return {
          get: (id) => sessions.get(id),
          list: () => [...sessions.values()],
        }
      }
      if (name === 'sessionQuery') {
        return {
          readTitleSnapshots: async (ids) => ids.map((id) => ({ status: 'fulfilled', value: { title: { title: `title-${id}` } } })),
          listEvents: async () => [],
          readEvent: async () => ({}),
        }
      }
      return undefined
    },
    connection: {
      fetch: {
        register(options) {
          routes.set(options.path, options.fetch)
        },
      },
    },
  }
  return { ctx, handlers, routes, cleanups }
}

function subagentSessions() {
  return new Map([
    ['agent-1', { header: { id: 'agent-1', origin: 'subagent', parentSession: 'parent-1' } }],
    ['parent-1', { header: { id: 'parent-1', origin: 'agent' } }],
  ])
}

function json(response) {
  return response.json()
}

test('host: счётчик субагентов, state.json, лента и settings.json', async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-notify-subagents-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = temp
  t.after(() => {
    process.env.DSH_HOME = previousHome
    fs.rmSync(temp, { recursive: true, force: true })
  })

  const first = makeHostCtx(subagentSessions())
  t.after(() => {
    for (const dispose of first.cleanups.reverse()) dispose()
  })
  apply(first.ctx)

  const feed = first.routes.get(FEED_PATH)
  const settingsRoute = first.routes.get(SETTINGS_PATH)
  assert.ok(feed !== undefined && settingsRoute !== undefined, 'маршруты зарегистрированы')

  // Базовый срез: счётчик нулевой.
  const base = await feed(new Request(`http://host${FEED_PATH}`)).then(json)
  assert.deepEqual(base.subagents, { active: 0, completed: 0, runs: [] })

  // Субагент начал ход: active = 1.
  first.handlers['session/event'](first.ctx.get('sessions').get('agent-1'), { type: 'turn/start', time: 1000, data: {} })
  await new Promise((resolve) => setTimeout(resolve, 20))
  const working = await feed(new Request(`http://host${FEED_PATH}`)).then(json)
  assert.equal(working.subagents.active, 1)
  assert.equal(working.subagents.completed, 0)
  assert.equal(working.subagents.runs.length, 1, 'в снимке есть запуск')
  assert.equal(working.subagents.runs[0].status, 'running')
  assert.equal(working.subagents.runs[0].name, 'title-agent-1', 'имя из заголовка сессии')
  assert.equal(working.subagents.runs[0].parentId, 'parent-1')

  // Субагент завершил ход: active = 0, completed = 1, счётчик на диске.
  first.handlers['session/event'](first.ctx.get('sessions').get('agent-1'), {
    type: 'turn/end',
    time: 5000,
    data: { reason: { kind: 'completed' } },
  })
  await new Promise((resolve) => setTimeout(resolve, 40))
  const done = await feed(new Request(`http://host${FEED_PATH}`)).then(json)
  assert.equal(done.subagents.active, 0)
  assert.equal(done.subagents.completed, 1)
  assert.equal(done.subagents.runs[0].status, 'done', 'запуск завершён')
  assert.equal(done.subagents.runs[0].durationMs, 4000, 'длительность сохранена')
  const state = JSON.parse(fs.readFileSync(path.join(temp, 'dsh-notify', 'state.json'), 'utf8'))
  assert.equal(state.completedSubagents, 1, 'счётчик сохранён в state.json')

  // В ленте за курсором: записи счётчика и плашка субагента с полями агента.
  const batch = await feed(new Request(`http://host${FEED_PATH}?cursor=${base.cursor}&hold=0`)).then(json)
  const kinds = batch.items.map((item) => item.kind)
  assert.ok(kinds.includes('subagents'), 'запись счётчика в ленте')
  assert.ok(kinds.includes('done'), 'плашка субагента в ленте')
  const toastItem = batch.items.find((item) => item.kind === 'done')
  assert.equal(toastItem.subagent, true, 'запись помечена subagent')
  assert.equal(toastItem.agentTitle, 'title-agent-1')
  assert.equal(toastItem.parentTitle, 'title-parent-1')
  assert.equal(toastItem.parentSessionId, 'parent-1')
  const statsItems = batch.items.filter((item) => item.kind === 'subagents')
  assert.ok(statsItems.length >= 2, 'записи счётчика на старте и на завершении')
  const lastStats = statsItems[statsItems.length - 1]
  assert.equal(lastStats.active, 0)
  assert.equal(lastStats.completed, 1)

  // Настройки: subagentInChat сохраняется в settings.json и читается обратно.
  const save = await settingsRoute(new Request(`http://host${SETTINGS_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ settings: { notifications: false, subagentInChat: true } }),
  })).then(json)
  assert.equal(save.ok, true)
  const fileSettings = JSON.parse(fs.readFileSync(path.join(temp, 'dsh-notify', 'settings.json'), 'utf8'))
  assert.equal(fileSettings.subagentInChat, true, 'настройка в settings.json')
  const readBack = await settingsRoute(new Request(`http://host${SETTINGS_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  })).then(json)
  assert.equal(readBack.ok, true)
  assert.equal(readBack.settings.subagentInChat, true, 'настройка читается из settings.json')

  // Новый хост (после перезапуска) читает счётчик завершённых с диска.
  const second = makeHostCtx(subagentSessions())
  t.after(() => {
    for (const dispose of second.cleanups.reverse()) dispose()
  })
  apply(second.ctx)
  const feed2 = second.routes.get(FEED_PATH)
  const base2 = await feed2(new Request(`http://host${FEED_PATH}`)).then(json)
  assert.deepEqual(base2.subagents, { active: 0, completed: 1, runs: [] }, 'счётчик пережил перезапуск хоста; подробности — в памяти')
})

test('host: карточка субагентов — модель, вложенность, ожидание подтверждения и ошибка', async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-notify-subagents-card-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = temp
  t.after(() => {
    process.env.DSH_HOME = previousHome
    fs.rmSync(temp, { recursive: true, force: true })
  })

  const sessions = new Map([
    ['parent-1', { header: { id: 'parent-1', origin: 'agent' } }],
    ['child-1', { header: { id: 'child-1', origin: 'subagent', parentSession: 'parent-1', delegationDepth: 1 } }],
    ['child-2', { header: { id: 'child-2', origin: 'subagent', parentSession: 'child-1', delegationDepth: 2 } }],
    ['child-3', { header: { id: 'child-3', origin: 'subagent', parentSession: 'parent-1', delegationDepth: 1 } }],
  ])
  const host = makeHostCtx(sessions)
  t.after(() => {
    for (const dispose of host.cleanups.reverse()) dispose()
  })
  apply(host.ctx)
  const feed = host.routes.get(FEED_PATH)
  const emit = (id, event) => host.handlers['session/event'](host.ctx.get('sessions').get(id), event)
  const snapshot = async () => {
    await new Promise((resolve) => setTimeout(resolve, 15))
    const payload = await feed(new Request(`http://host${FEED_PATH}`)).then(json)
    return payload.subagents
  }

  const t0 = Date.now() - 10000
  emit('child-1', { type: 'turn/start', time: t0, data: {} })
  emit('child-1', { type: 'request/context', data: { provider: 'deepseek', model: 'deepseek-chat' } })
  let subagents = await snapshot()
  assert.equal(subagents.active, 1)
  assert.equal(subagents.runs[0].model, 'deepseek-chat', 'модель взята из request/context')
  assert.equal(subagents.runs[0].provider, 'deepseek')
  assert.equal(subagents.runs[0].waiting, false)

  emit('child-1', { type: 'approval/asked', data: {} })
  subagents = await snapshot()
  assert.equal(subagents.runs[0].waiting, true, 'ожидание подтверждения включено')
  emit('child-1', { type: 'approval/decided', data: {} })
  subagents = await snapshot()
  assert.equal(subagents.runs[0].waiting, false, 'после решения ожидание снято')
  emit('child-1', { type: 'tool/call', data: { name: 'ask_user_question' } })
  subagents = await snapshot()
  assert.equal(subagents.runs[0].waiting, true, 'вопрос пользователю — тоже ожидание')
  emit('child-1', { type: 'tool/result', data: {} })
  subagents = await snapshot()
  assert.equal(subagents.runs[0].waiting, false, 'результат инструмента снимает ожидание')

  // Родитель объявляет имя задачи субагента: у дочерних сессий своего заголовка нет.
  emit('parent-1', { type: 'subagent/catalog', data: { childId: 'child-1', label: 'Долгий субагент', name: 'notify-card-wait' } })
  subagents = await snapshot()
  assert.equal(subagents.runs.find(run => run.id === 'child-1').name, 'Долгий субагент', 'имя из subagent/catalog')

  emit('child-2', { type: 'turn/start', time: t0 + 1000, data: {} })
  subagents = await snapshot()
  const nested = subagents.runs.find(run => run.id === 'child-2')
  assert.ok(nested !== undefined, 'вложенный запуск в снимке')
  assert.equal(nested.depth, 2, 'глубина вложенности')
  assert.equal(nested.parentId, 'child-1', 'родитель вложенного запуска')
  assert.equal(nested.name, 'title-child-2')

  emit('child-1', { type: 'turn/end', time: t0 + 4000, data: { reason: { kind: 'completed' } } })
  emit('parent-1', { type: 'subagent/catalog', data: { childId: 'child-3', label: 'Проверка отчёта', name: 'check-report' } })
  emit('child-3', { type: 'turn/start', time: t0 + 5000, data: {} })
  emit('child-3', {
    type: 'turn/end',
    time: t0 + 8000,
    data: { reason: { kind: 'error', error: { message: 'Соединение закрыто' } } },
  })
  subagents = await snapshot()
  assert.equal(subagents.active, 1, 'child-2 ещё работает')
  const done = subagents.runs.find(run => run.id === 'child-1')
  assert.equal(done.status, 'done')
  assert.equal(done.durationMs, 4000)
  const failed = subagents.runs.find(run => run.id === 'child-3')
  assert.equal(failed.status, 'failed')
  assert.equal(failed.reason, 'error')
  assert.equal(failed.message, 'Соединение закрыто')
  assert.equal(failed.name, 'Проверка отчёта', 'каталог, пришедший раньше turn/start, тоже даёт имя')
  assert.equal(failed.durationMs, 3000)
  assert.ok(subagents.runs.indexOf(failed) < subagents.runs.indexOf(done), 'ошибки идут раньше готовых')
  assert.equal(subagents.completed, 2, 'счётчик завершённых учитывает оба закрытых хода')

  // Абонентский turn не попадает в карточку субагентов.
  emit('parent-1', { type: 'turn/start', time: t0, data: {} })
  emit('parent-1', { type: 'turn/end', time: t0 + 100, data: { reason: { kind: 'completed' } } })
  subagents = await snapshot()
  assert.equal(subagents.runs.some(run => run.id === 'parent-1'), false, 'обычная сессия не считается субагентом')
})
