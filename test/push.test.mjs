// Единый канал уведомлений: публичный POST /api/dsh-notify/push, дедупликация
// по dedupeKey на 7 дней, лимит одно уведомление в минуту на source, валидация
// полей и запись в историю. Клиент рисует серую плашку с «Перезагрузить»,
// держит не больше одной плашки на source и закрывает её по ×.
//
//   node --test test/push.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  apply,
  decidePush,
  validatePush,
  FEED_PATH,
  PUSH_PATH,
  PUSH_DEDUPE_MS,
  PUSH_THROTTLE_MS,
} from '../index.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const SOURCE = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8')

/* --- pure: валидация и решение приёма ------------------------------------- */

const GOOD = {
  source: 'dsh-expenses',
  tone: 'info',
  title: 'Доступно обновление «Расходы»',
  message: 'Установлена 0.4.17, доступна 0.4.18.',
  dedupeKey: 'expenses-update:0.4.18',
  actions: [{ id: 'reload', label: 'Перезагрузить', type: 'reload' }],
}

test('validatePush: пример из ТЗ принимается и нормализуется', () => {
  const checked = validatePush(GOOD)
  assert.equal(checked.ok, true)
  assert.deepEqual(checked.push, {
    source: 'dsh-expenses',
    tone: 'info',
    title: GOOD.title,
    message: GOOD.message,
    dedupeKey: 'expenses-update:0.4.18',
    actions: [{ id: 'reload', label: 'Перезагрузить', type: 'reload' }],
  })
  // tone по умолчанию — info, действия и ключ необязательны.
  const minimal = validatePush({ source: 'dsh-notify', title: 'Готово' })
  assert.equal(minimal.ok, true)
  assert.equal(minimal.push.tone, 'info')
  assert.equal(minimal.push.dedupeKey, '')
  assert.deepEqual(minimal.push.actions, [])
})

test('validatePush: отказ на кривые поля и размеры', () => {
  const cases = [
    [null, 'JSON-объектом'],
    [[], 'JSON-объектом'],
    [{ title: 'без источника' }, 'source'],
    [{ source: '-- плохой --', title: 'x' }, 'source'],
    [{ source: 'a', title: 'x', tone: 'critical' }, 'tone'],
    [{ source: 'a' }, 'title'],
    [{ source: 'a', title: 'x'.repeat(161) }, 'title длиннее'],
    [{ source: 'a', title: 'x', message: 'x'.repeat(601) }, 'message длиннее'],
    [{ source: 'a', title: 'x', dedupeKey: 42 }, 'dedupeKey'],
    [{ source: 'a', title: 'x', actions: 'reload' }, 'actions должен быть массивом'],
    [{ source: 'a', title: 'x', actions: [{ type: 'open' }] }, "только 'reload'"],
    [{ source: 'a', title: 'x', actions: [{ type: 'reload', label: 'x'.repeat(49) }] }, 'actions.label'],
    [{ source: 'a', title: 'x', actions: [{ type: 'reload' }, { type: 'reload' }, { type: 'reload' }, { type: 'reload' }] }, 'не больше'],
    [{ source: 'a', title: 'x', extra: 'y'.repeat(17000) }, 'тело больше'],
  ]
  for (const [payload, needle] of cases) {
    const checked = validatePush(payload)
    assert.equal(checked.ok, false, `должен отказать: ${JSON.stringify(payload).slice(0, 80)}`)
    assert.match(checked.error, new RegExp(needle, 'u'))
  }
})

test('decidePush: dedupeKey живёт 7 дней, затем лимит минуты', () => {
  const state = { dedupe: {}, throttle: {} }
  const push = { source: 'dsh-expenses', dedupeKey: 'expenses-update:0.4.18' }
  const start = 1_000_000
  assert.deepEqual(decidePush(state, push, start), { ok: true, accepted: true, deduped: false, throttled: false })

  // Внутри недели — повтор, даже если лимит минуты уже прошёл.
  assert.deepEqual(decidePush(state, push, start + PUSH_DEDUPE_MS - 1), {
    ok: true,
    accepted: false,
    deduped: true,
    throttled: false,
  })
  // Неделя вышла — ключ забыт, окно лимита тоже, уведомление принимается снова.
  const afterWeek = start + PUSH_DEDUPE_MS
  assert.deepEqual(decidePush(state, push, afterWeek), { ok: true, accepted: true, deduped: false, throttled: false })
  // Через 7 дней ключ вычищен из состояния, а не растёт бесконечно.
  assert.deepEqual(Object.keys(state.dedupe), [push.dedupeKey])
})

test('decidePush: одно уведомление в минуту на source, другие источники не задеты', () => {
  const state = { dedupe: {}, throttle: {} }
  const at = 2_000_000
  assert.equal(decidePush(state, { source: 'dsh-expenses', dedupeKey: 'a' }, at).accepted, true)
  assert.equal(decidePush(state, { source: 'dsh-expenses', dedupeKey: 'b' }, at + 1).throttled, true)
  assert.equal(decidePush(state, { source: 'dsh-notify', dedupeKey: 'c' }, at + 1).accepted, true)
  assert.equal(decidePush(state, { source: 'dsh-expenses', dedupeKey: 'b' }, at + PUSH_THROTTLE_MS).accepted, true)
})

/* --- host: маршрут, лента, история ---------------------------------------- */

function makeHostCtx() {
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
        return { get: () => undefined, list: () => [] }
      }
      if (name === 'sessionQuery') {
        return {
          readTitleSnapshots: async () => [],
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
          return () => {}
        },
      },
    },
  }
  return { ctx, handlers, routes, cleanups }
}

function postPush(route, payload) {
  return route(new Request(`http://host${PUSH_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  }))
}

function readHistory(temp) {
  const file = path.join(temp, 'dsh-notify', 'push-history.jsonl')
  if (!fs.existsSync(file)) return []
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
}

test('host: публичный push — приём, дедуп, лимит, валидация, история и лента', async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-notify-push-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = temp
  t.after(() => {
    process.env.DSH_HOME = previousHome
    fs.rmSync(temp, { recursive: true, force: true })
  })

  const first = makeHostCtx()
  t.after(() => {
    for (const dispose of first.cleanups.reverse()) dispose()
  })
  apply(first.ctx)

  const push = first.routes.get(PUSH_PATH)
  const feed = first.routes.get(FEED_PATH)
  assert.ok(push !== undefined, 'маршрут /api/dsh-notify/push зарегистрирован')
  assert.ok(feed !== undefined, 'лента зарегистрирована')
  const baseline = await feed(new Request(`http://host${FEED_PATH}`)).then(value => value.json())

  const response = await postPush(push, GOOD)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true, accepted: true, deduped: false, throttled: false })

  // Принятое уведомление легло в ленту полным набором полей.
  const batch = await feed(new Request(`http://host${FEED_PATH}?cursor=${baseline.cursor}&hold=0`)).then(value => value.json())
  const item = batch.items.find(entry => entry.kind === 'push')
  assert.ok(item !== undefined, 'запись push в ленте')
  assert.equal(item.source, 'dsh-expenses')
  assert.equal(item.tone, 'info')
  assert.equal(item.title, GOOD.title)
  assert.equal(item.message, GOOD.message)
  assert.equal(item.key, 'expenses-update:0.4.18')
  assert.deepEqual(item.actions, [{ id: 'reload', label: 'Перезагрузить', type: 'reload' }])

  // Тот же dedupeKey — повтор (дедуп проверяется раньше лимита).
  assert.deepEqual(await postPush(push, GOOD).then(value => value.json()), {
    ok: true,
    accepted: false,
    deduped: true,
    throttled: false,
  })
  // Другой ключ того же источника в пределах минуты — подавлен лимитом.
  assert.deepEqual(await postPush(push, { ...GOOD, dedupeKey: 'expenses-update:test' }).then(value => value.json()), {
    ok: true,
    accepted: false,
    deduped: false,
    throttled: true,
  })
  // Другой источник с другим ключом принимается сразу.
  assert.equal((await postPush(push, { ...GOOD, source: 'dsh-notify', dedupeKey: 'notify-update:test' }).then(value => value.json())).accepted, true)

  // Валидация: понятная причина и 400.
  const invalid = await postPush(push, { source: 'dsh-expenses', title: 'x', tone: 'critical' })
  assert.equal(invalid.status, 400)
  const invalidBody = await invalid.json()
  assert.equal(invalidBody.ok, false)
  assert.equal(invalidBody.accepted, false)
  assert.match(invalidBody.error, /tone/u)
  // Слишком большое тело отсекается по заявленной длине до чтения.
  const huge = await push({
    headers: { get: () => String(20 * 1024) },
    json: async () => ({ source: 'dsh-expenses', title: 'x' }),
  })
  assert.equal(huge.status, 413)

  const history = readHistory(temp)
  const statuses = history.map(entry => entry.status)
  for (const status of ['accepted', 'deduped', 'throttled', 'invalid']) {
    assert.ok(statuses.includes(status), `в истории есть ${status}`)
  }
  const throttledEntry = history.find(entry => entry.status === 'throttled')
  assert.equal(throttledEntry.source, 'dsh-expenses', 'подавление записано с источником')

  // Состояние на диске: перезапуск хоста не повторяет уже показанное.
  const state = JSON.parse(fs.readFileSync(path.join(temp, 'dsh-notify', 'push-state.json'), 'utf8'))
  assert.ok(Number.isFinite(state.dedupe['expenses-update:0.4.18']), 'dedupeKey записан на диск')
  assert.ok(Number.isFinite(state.throttle['dsh-expenses']), 'время последнего приёма по source записано')

  for (const dispose of first.cleanups.reverse()) dispose()
  first.cleanups.length = 0

  const second = makeHostCtx()
  t.after(() => {
    for (const dispose of second.cleanups.reverse()) dispose()
  })
  apply(second.ctx)
  const push2 = second.routes.get(PUSH_PATH)
  const repeated = await postPush(push2, GOOD).then(value => value.json())
  assert.equal(repeated.deduped, true, 'дедупликация переживает перезапуск хоста')
})

/* --- browser: серая плашка ------------------------------------------------ */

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

function find(node, predicate) {
  const found = []
  walk(node, (element) => {
    if (predicate(element)) found.push(element)
  })
  return found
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

/** Загрузить браузерную половину с поддельным окном и счётчиком перезагрузок. */
function boot() {
  let capturedModule
  const reload = { count: 0 }
  const window = {
    __ModuleLoader__: { load: (mod) => { capturedModule = mod } },
    localStorage: {
      getItem: () => null,
      setItem: () => {},
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    navigator: { platform: 'Win32', userAgentData: { platform: 'Windows' } },
    location: { reload: () => { reload.count += 1 } },
    fetch: () => Promise.resolve({ ok: false, json: async () => ({}) }),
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
  exportsObject.apply({
    locale: {
      bind: () => (key) => key,
      register: () => () => {},
      subscribe: () => () => {},
    },
    effect: (fn) => {
      const dispose = fn()
      if (typeof dispose !== 'function') throw new Error('effect returned no disposer')
    },
    on: () => () => {},
    slots: {
      inject: (name, fn) => fn(),
      register: (options, component) => {
        registered.push({ options, component })
        return () => {}
      },
    },
  })
  return { registered, controller: window.__dshNotifyController, reload }
}

const PUSH_ITEM = {
  kind: 'push',
  source: 'dsh-expenses',
  tone: 'info',
  title: 'Доступно обновление «Расходы»',
  message: 'Установлена 0.4.17, доступна 0.4.18.',
  actions: [{ id: 'reload', label: 'Перезагрузить', type: 'reload' }],
}

test('client: push рисует серую плашку и не попадает в стек тостов', () => {
  const { registered, controller } = boot()
  assert.ok(controller !== undefined, 'живой контроллер')
  try {
    controller.ingest(PUSH_ITEM)
    assert.equal(controller.plates.get().length, 1, 'плашка в store канала')
    assert.equal(controller.toasts.get().length, 0, 'тост не создаётся')

    const overlay = registered.find((entry) => entry.options.name === 'shell.overlay')
    const tree = render(createElement(overlay.component, {}))
    const plate = find(tree, (element) => String(element.props.className ?? '').startsWith('dsh-ntf-plate dsh-ntf-plate-'))[0]
    assert.ok(plate !== undefined, 'плашка отрисована')
    assert.match(plate.props.className, /dsh-ntf-plate-info/)
    assert.equal(plate.props['data-source'], 'dsh-expenses')
    assert.equal(texts(find(plate, (element) => element.props.className === 'dsh-ntf-plate-title')[0]).join(''), PUSH_ITEM.title)
    assert.equal(texts(find(plate, (element) => element.props.className === 'dsh-ntf-plate-text')[0]).join(''), PUSH_ITEM.message)
  } finally {
    controller.dispose()
  }
})

test('client: не больше одной плашки на source, reload и закрытие', () => {
  const { registered, controller, reload } = boot()
  assert.ok(controller !== undefined, 'живой контроллер')
  try {
    controller.ingest(PUSH_ITEM)
    controller.ingest({ ...PUSH_ITEM, title: 'Повторное уведомление «Расходы»' })
    assert.equal(controller.plates.get().length, 1, 'одна плашка на source')
    assert.equal(controller.plates.get()[0].title, 'Повторное уведомление «Расходы»', 'новая заменила старую')

    controller.ingest({ ...PUSH_ITEM, source: 'dsh-notify', tone: 'success', title: 'Обновление установлено' })
    assert.equal(controller.plates.get().length, 2, 'другой источник — своя плашка')

    // Четвёртый источник вытесняет самый старый: одновременно живут три.
    for (const source of ['plugin-a', 'plugin-b']) controller.ingest({ ...PUSH_ITEM, source, title: `Новость ${source}` })
    assert.equal(controller.plates.get().length, 3, 'не больше трёх плашек одновременно')

    const overlay = registered.find((entry) => entry.options.name === 'shell.overlay')
    const tree = render(createElement(overlay.component, {}))
    assert.equal(find(tree, (element) => String(element.props.className ?? '').startsWith('dsh-ntf-plate dsh-ntf-plate-')).length, 3)

    const reloadButton = find(tree, (element) => element.type === 'button' && element.props.className === 'dsh-ntf-plate-btn')[0]
    assert.ok(reloadButton !== undefined, 'кнопка действия')
    reloadButton.props.onClick()
    assert.equal(reload.count, 1, 'действие reload перезагружает страницу')

    const close = find(tree, (element) => element.type === 'button' && element.props.className === 'dsh-ntf-plate-close')[0]
    assert.ok(close !== undefined, 'кнопка закрытия')
    const before = controller.plates.get().length
    close.props.onClick()
    assert.equal(controller.plates.get().length, before - 1, '× убирает плашку')
  } finally {
    controller.dispose()
  }
})

test('client: CSS плашки — surface-2, border-l2, полоса 3px, radius 10, hover/focus, 640', () => {
  const { registered, controller } = boot()
  assert.ok(controller !== undefined, 'живой контроллер')
  try {
    const overlay = registered.find((entry) => entry.options.name === 'shell.overlay')
    const tree = render(createElement(overlay.component, {}))
    const css = texts(find(tree, (element) => element.type === 'style')[0]).join('')
    assert.match(css, /\.dsh-ntf-plate\{[^}]*background:var\(--dsw-alias-bg-layer-2\)/u, 'фон surface-2')
    assert.match(css, /\.dsh-ntf-plate\{[^}]*border:1px solid var\(--dsw-alias-border-l2\)/u, 'рамка border-l2')
    assert.match(css, /\.dsh-ntf-plate\{[^}]*border-radius:10px/u, 'радиус 10')
    assert.match(css, /\.dsh-ntf-plate::before\{[^}]*width:3px/u, 'полоса тона 3px слева')
    assert.match(css, /\.dsh-ntf-plate-info\{--dsh-ntf-tone:var\(--dsw-alias-brand-primary\)\}/u)
    assert.match(css, /\.dsh-ntf-plate-error\{--dsh-ntf-tone:var\(--dsw-alias-state-error-primary\)\}/u)
    assert.match(css, /\.dsh-ntf-plate-btn:hover\{/u, 'hover у кнопки')
    assert.match(css, /\.dsh-ntf-plate-btn:focus-visible\{[^}]*outline:2px solid/u, 'focus-visible у кнопки')
    assert.match(css, /\.dsh-ntf-plate-close:hover\{/u, 'hover у закрытия')
    assert.match(css, /@media \(max-width:640px\)\{[^}]*\.dsh-ntf-plate/u, 'адаптив 640')
  } finally {
    controller.dispose()
  }
})

test('client: битых символов в исходнике нет', () => {
  assert.equal(SOURCE.includes('\uFFFD'), false, 'нет символа замены')
})

test('сквозной сценарий: POST от плагина → лента → серая плашка в браузере', async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-notify-e2e-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = temp
  t.after(() => {
    process.env.DSH_HOME = previousHome
    fs.rmSync(temp, { recursive: true, force: true })
  })

  const host = makeHostCtx()
  t.after(() => {
    for (const dispose of host.cleanups.reverse()) dispose()
  })
  apply(host.ctx)
  const push = host.routes.get(PUSH_PATH)
  const feed = host.routes.get(FEED_PATH)
  const baseline = await feed(new Request(`http://host${FEED_PATH}`)).then(value => value.json())

  // Так dsh-expenses сообщает о новой версии.
  const answer = await postPush(push, {
    source: 'dsh-expenses',
    tone: 'info',
    title: 'Доступно обновление «Расходы»',
    message: 'Установлена 0.4.17, доступна 0.4.18.',
    dedupeKey: 'expenses-update:0.4.18',
    actions: [{ type: 'reload', label: 'Перезагрузить' }],
  }).then(value => value.json())
  assert.equal(answer.accepted, true)

  const batch = await feed(new Request(`http://host${FEED_PATH}?cursor=${baseline.cursor}&hold=0`)).then(value => value.json())
  const record = batch.items.find(entry => entry.kind === 'push')

  // Браузер получает ту же запись и рисует плашку.
  const { registered, controller, reload } = boot()
  assert.ok(controller !== undefined, 'живой контроллер')
  try {
    controller.ingest(record)
    const overlay = registered.find((entry) => entry.options.name === 'shell.overlay')
    const tree = render(createElement(overlay.component, {}))
    const plate = find(tree, (element) => String(element.props.className ?? '').startsWith('dsh-ntf-plate dsh-ntf-plate-'))[0]
    assert.ok(plate !== undefined, 'плашка отрисована')
    assert.equal(texts(find(plate, (element) => element.props.className === 'dsh-ntf-plate-title')[0]).join(''), record.title)
    assert.equal(texts(find(plate, (element) => element.props.className === 'dsh-ntf-plate-text')[0]).join(''), record.message)
    const button = find(plate, (element) => element.type === 'button' && element.props.className === 'dsh-ntf-plate-btn')[0]
    assert.ok(button !== undefined, 'кнопка из actions')
    assert.equal(texts(button).join(''), 'Перезагрузить')
    button.props.onClick()
    assert.equal(reload.count, 1, 'window.location.reload вызван')
  } finally {
    controller.dispose()
  }
})
