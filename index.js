/**
 * Host half of the task-notification bundle.
 *
 * The browser needs three facts the page cannot derive by itself: a turn just
 * finished, the agent is now waiting for a person, and a turn failed. All three
 * live in the Host, so this half observes the committed Session feed — turn
 * boundaries, approval audit events and `ask_user_question` calls — folds them
 * into small notification records, and serves them through an authenticated
 * long-poll route the Client half reads.
 *
 * The feed is a plain array keyed by an ascending id: a consumer asks for
 * "everything after N" and the request parks until something arrives or the
 * hold expires, so an idle page costs one quiet HTTP request every few seconds
 * and a busy page is told immediately. Records are transport-level data only —
 * no model request reads them.
 */

import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'notify'
export const inject = ['connection']

/** Authenticated Fetch route the Client half long-polls. */
export const FEED_PATH = '/api/dsh-notify/feed'

/** Authenticated Fetch route for presentation sync and native-card control. */
export const SETTINGS_PATH = '/api/dsh-notify/settings'

/** Файл с настройками в профиле: живёт на диске, а не в браузере. */

/** Записать событие в общий журнал плагина. */
async function appendLog(kind, ok, text) {
  try {
    const home = process.env.DSH_HOME
    const base = typeof home === 'string' && home !== '' ? home : join(homedir(), '.dsh')
    const dir = join(base, 'dsh-notify')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'log.jsonl'), JSON.stringify({ at: new Date().toISOString(), plugin: 'dsh-notify', kind, ok, text }) + '\n', { encoding: 'utf8', flag: 'a' })
  } catch {
    // журнал необязателен
  }
}

function settingsFile() {
  const home = process.env.DSH_HOME
  const base = typeof home === 'string' && home !== '' ? home : join(homedir(), '.dsh')
  return join(base, 'dsh-notify', 'settings.json')
}

/** Файл счётчика завершённых субагентов: переживает перезапуск хоста. */
function stateFile() {
  const home = process.env.DSH_HOME
  const base = typeof home === 'string' && home !== '' ? home : join(homedir(), '.dsh')
  return join(base, 'dsh-notify', 'state.json')
}

export const CONTROL_PATH = '/api/dsh-notify/control'

/** Состояние дедупликации push-уведомлений: живёт на диске между запусками. */
function pushStateFile() {
  const home = process.env.DSH_HOME
  const base = typeof home === 'string' && home !== '' ? home : join(homedir(), '.dsh')
  return join(base, 'dsh-notify', 'push-state.json')
}

/** История принятых/схлопнутых/подавленных уведомлений — по строке на запрос. */
function pushHistoryFile() {
  const home = process.env.DSH_HOME
  const base = typeof home === 'string' && home !== '' ? home : join(homedir(), '.dsh')
  return join(base, 'dsh-notify', 'push-history.jsonl')
}

/** This installed package, the directory a self-update replaces files in. */
export const PACKAGE_DIR = dirname(fileURLToPath(import.meta.url))

/** Сколько карточек влезает на экран; страница присылает расчёт по высоте экрана. */
export const MAX_NATIVE_CARDS = 8

/** The Windows companion that draws the card above every other application. */
const NATIVE_SCRIPT = fileURLToPath(new URL('./native/notify.ps1', import.meta.url))

/** Longest wait for a Session title before the notice goes out without it. */
export const TITLE_WAIT_MS = 400

/** A pending-interaction scan is reused for this long between page opens. */
export const PENDING_TTL_MS = 4_000

/** How long one poll may park before the Host answers with an empty batch. */
export const HOLD_MS = 12_000

/** Records kept for a consumer that reconnects after a short gap. */
export const MAX_ITEMS = 200

/** Longest free-text fragment a notification carries. */
export const MAX_TEXT = 240

/** A repeated Agent error inside this window belongs to the turn that already reported one. */
export const ERROR_DEDUPE_MS = 4_000

/** A Session title is reused for this long before the log is read again. */
export const TITLE_TTL_MS = 60_000

/** GitHub repository this bundle updates itself from. */
export const UPDATE_OWNER = 'mikhailnarzik-source'
export const UPDATE_REPO = 'dsh-notify'
export const UPDATE_BRANCH = 'main'

/** First automatic check after the Host starts. */
export const UPDATE_CHECK_DELAY_MS = 6_000

/** How often a long-running Host checks again. */
export const UPDATE_RECHECK_MS = 6 * 60 * 60 * 1_000

/** Deadline of one file download during a self-update. */
export const UPDATE_TIMEOUT_MS = 20_000

/**
 * Files a self-update replaces. The package contains nothing else at runtime;
 * docs and test tools are left alone so an update cannot break them.
 */
export const UPDATE_FILES = [
  'package.json',
  'index.js',
  'client.js',
  'cordis.patch.yml',
  'icon.svg',
  'locale/en.json',
  'locale/ru.json',
  'native/notify.ps1',
  'README.md',
]

// --- единый канал уведомлений ----------------------------------------------
// Любой плагин присылает короткое уведомление на публичный маршрут, а эта пара
// рисует его серой плашкой в общем стиле. Дедупликация по dedupeKey переживает
// перезапуск (7 дней на диске), лимит — одно уведомление в минуту на source.

/** Публичный маршрут приёма уведомлений от других плагинов. */
export const PUSH_PATH = '/api/dsh-notify/push'

/** Одно и то же уведомление (dedupeKey) не повторяется неделю. */
export const PUSH_DEDUPE_MS = 7 * 24 * 60 * 60 * 1000

/** Не больше одного уведомления в минуту от одного источника. */
export const PUSH_THROTTLE_MS = 60 * 1000

/** Тона полосы плашки. */
export const PUSH_TONES = ['info', 'success', 'warn', 'error']

/** Пределы полей: длиннее — отказ, а не тихое обрезание. */
export const PUSH_MAX_SOURCE = 64
export const PUSH_MAX_TITLE = 160
export const PUSH_MAX_MESSAGE = 600
export const PUSH_MAX_DEDUPE_KEY = 200
export const PUSH_MAX_ACTIONS = 3
export const PUSH_MAX_ACTION_ID = 64
export const PUSH_MAX_ACTION_LABEL = 48
export const PUSH_MAX_BYTES = 16 * 1024

/** Разобрать и проверить тело push-запроса; на ошибку — понятная причина. */
export function validatePush(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, error: 'тело должно быть JSON-объектом' }
  }
  let bytes
  try {
    bytes = Buffer.byteLength(JSON.stringify(payload), 'utf8')
  } catch {
    return { ok: false, error: 'тело не сериализуется в JSON' }
  }
  if (bytes > PUSH_MAX_BYTES) return { ok: false, error: `тело больше ${PUSH_MAX_BYTES} байт` }
  const source = typeof payload.source === 'string' ? payload.source.trim() : ''
  if (source === '') return { ok: false, error: 'source обязателен' }
  if (source.length > PUSH_MAX_SOURCE) return { ok: false, error: `source длиннее ${PUSH_MAX_SOURCE} символов` }
  if (!/^[a-z0-9][a-z0-9._-]*$/iu.test(source)) {
    return { ok: false, error: 'source: только буквы, цифры, точка, дефис и подчёркивание' }
  }
  const tone = payload.tone === undefined ? 'info' : payload.tone
  if (typeof tone !== 'string' || !PUSH_TONES.includes(tone)) {
    return { ok: false, error: `tone: одно из ${PUSH_TONES.join(', ')}` }
  }
  const title = typeof payload.title === 'string' ? payload.title.trim() : ''
  if (title === '') return { ok: false, error: 'title обязателен' }
  if (title.length > PUSH_MAX_TITLE) return { ok: false, error: `title длиннее ${PUSH_MAX_TITLE} символов` }
  const message = typeof payload.message === 'string' ? payload.message.trim() : ''
  if (message.length > PUSH_MAX_MESSAGE) return { ok: false, error: `message длиннее ${PUSH_MAX_MESSAGE} символов` }
  const rawDedupeKey = payload.dedupeKey === undefined || payload.dedupeKey === null ? '' : payload.dedupeKey
  if (typeof rawDedupeKey !== 'string') return { ok: false, error: 'dedupeKey должен быть строкой' }
  const dedupeKey = rawDedupeKey.trim()
  if (dedupeKey.length > PUSH_MAX_DEDUPE_KEY) {
    return { ok: false, error: `dedupeKey длиннее ${PUSH_MAX_DEDUPE_KEY} символов` }
  }
  const rawActions = payload.actions === undefined || payload.actions === null ? [] : payload.actions
  if (!Array.isArray(rawActions)) return { ok: false, error: 'actions должен быть массивом' }
  if (rawActions.length > PUSH_MAX_ACTIONS) return { ok: false, error: `actions: не больше ${PUSH_MAX_ACTIONS}` }
  const actions = []
  for (const raw of rawActions) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: 'actions: каждый элемент — объект' }
    }
    if (raw.type !== 'reload') return { ok: false, error: "actions.type: поддерживается только 'reload'" }
    const id = raw.id === undefined || raw.id === null ? 'reload' : raw.id
    if (typeof id !== 'string' || id === '' || id.length > PUSH_MAX_ACTION_ID) {
      return { ok: false, error: `actions.id: строка до ${PUSH_MAX_ACTION_ID} символов` }
    }
    const label = raw.label === undefined || raw.label === null ? '' : raw.label
    if (typeof label !== 'string' || label.length > PUSH_MAX_ACTION_LABEL) {
      return { ok: false, error: `actions.label: строка до ${PUSH_MAX_ACTION_LABEL} символов` }
    }
    actions.push({ id, label: label.trim(), type: 'reload' })
  }
  return { ok: true, push: { source, tone, title, message, dedupeKey, actions } }
}

/**
 * Решить судьбу уведомления и обновить состояние: `dedupeKey` внутри 7 дней —
 * повтор, иначе лимит источника (60 c) — подавление, иначе приём. Состояние
 * мутируется: так решение и запись на диск остаются одной операцией.
 */
export function decidePush(state, push, now = Date.now()) {
  const at = Number.isFinite(now) ? now : Date.now()
  if (state === null || typeof state !== 'object') throw new Error('push state must be an object')
  if (state.dedupe === null || typeof state.dedupe !== 'object' || Array.isArray(state.dedupe)) state.dedupe = {}
  if (state.throttle === null || typeof state.throttle !== 'object' || Array.isArray(state.throttle)) state.throttle = {}
  for (const key of Object.keys(state.dedupe)) {
    if (!Number.isFinite(state.dedupe[key]) || at - state.dedupe[key] >= PUSH_DEDUPE_MS) delete state.dedupe[key]
  }
  if (push.dedupeKey !== '' && Number.isFinite(state.dedupe[push.dedupeKey])) {
    return { ok: true, accepted: false, deduped: true, throttled: false }
  }
  if (Number.isFinite(state.throttle[push.source]) && at - state.throttle[push.source] < PUSH_THROTTLE_MS) {
    return { ok: true, accepted: false, deduped: false, throttled: true }
  }
  if (push.dedupeKey !== '') state.dedupe[push.dedupeKey] = at
  state.throttle[push.source] = at
  return { ok: true, accepted: true, deduped: false, throttled: false }
}

/** Collapse whitespace and cap a free-text fragment for a toast. */
export function clip(value, max = MAX_TEXT) {
  const text = typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim() : ''
  if (text === '') return ''
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** One readable line for an unknown thrown value. */
export function errorText(error) {
  if (error === null || error === undefined) return ''
  if (typeof error === 'string') return clip(error)
  if (typeof error === 'object' && typeof error.message === 'string') return clip(error.message)
  if (typeof error === 'object' && typeof error.reason === 'string') return clip(error.reason)
  return clip(String(error))
}

/** A comparable semantic version, or null when the text is not one. */
export function parseVersion(value) {
  const text = typeof value === 'string' ? value.trim().replace(/^v/u, '') : ''
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/u.exec(text)
  if (match === null) return null
  return {
    parts: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ?? '',
  }
}

/** Negative, zero or positive when `left` is older, equal or newer than `right`. */
export function compareVersions(left, right) {
  const a = parseVersion(left)
  const b = parseVersion(right)
  if (a === null || b === null) return 0
  for (let index = 0; index < 3; index += 1) {
    if (a.parts[index] !== b.parts[index]) return a.parts[index] < b.parts[index] ? -1 : 1
  }
  if (a.prerelease === b.prerelease) return 0
  if (a.prerelease === '') return 1
  if (b.prerelease === '') return -1
  return a.prerelease < b.prerelease ? -1 : 1
}

/** The GitHub repository a package updates itself from, or this bundle's own. */
export function updateSourceOf(pkg) {
  const raw = pkg !== null && typeof pkg === 'object'
    ? (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url)
    : undefined
  const text = typeof raw === 'string' ? raw : ''
  const match = /github\.com[/:]([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:[/#?].*)?$/u.exec(text)
  if (match !== null) return { owner: match[1], repo: match[2], branch: UPDATE_BRANCH }
  return { owner: UPDATE_OWNER, repo: UPDATE_REPO, branch: UPDATE_BRANCH }
}

/** JSON answer with the no-store policy a live feed deserves. */
function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

/**
 * Own one notification feed for this profile.
 * @param ctx - the plugin context; `connection` is required, session query optional.
 */
export function apply(ctx) {
  /** Cancels every parked poll when the plugin unloads. */
  const lifetime = new AbortController()
  ctx.effect(() => () => lifetime.abort(), 'notify: release parked polls')

  // Ids are seeded from the clock so a record from a restarted Host is always
  // newer than any cursor a page kept from the previous generation.
  let sequence = Date.now()
  /** Distinguishes this Host generation from a previous one so a page can re-baseline. */
  const epoch = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  /** Published records, oldest first; bounded by MAX_ITEMS. */
  const feed = []
  /** Resolvers of polls that are waiting for the next record. */
  const waiters = new Set()
  /** Session id → start of its open turn. */
  const turnStarts = new Map()
  /** Session id → последний или текущий запуск субагента для карточки подробностей. */
  const subagentRuns = new Map()
  /** Child session id → имя и подпись из события subagent/catalog родителя. */
  const subagentCatalog = new Map()
  /** Сколько запусков субагентов держим в памяти и в снимке. */
  const MAX_SUBAGENT_RUNS = 60
  const MAX_SUBAGENT_DONE = 12
  const MAX_SUBAGENT_FAILED = 5
  /** Сколько субагентов завершили ход за всё время; счётчик лежит на диске. */
  let completedSubagents = 0
  try {
    const stored = JSON.parse(readFileSync(stateFile(), 'utf8'))
    if (stored !== null && typeof stored === 'object' && Number.isFinite(stored.completedSubagents)) {
      completedSubagents = Math.max(0, Math.floor(stored.completedSubagents))
    }
  } catch {
    // файла ещё нет — счётчик начинается с нуля
  }

  /** Сохранить счётчик завершённых субагентов; сбой записи не важен. */
  function saveSubagentState() {
    try {
      mkdirSync(dirname(stateFile()), { recursive: true })
      writeFileSync(stateFile(), JSON.stringify({ completedSubagents }) + '\n', 'utf8')
    } catch {
      // счётчик необязателен
    }
  }

  /** Обновить имя запуска из заголовка сессии, когда он доступен. */
  function refreshSubagentName(run) {
    const catalog = subagentCatalog.get(run.id)
    const catalogName = catalog !== undefined ? (catalog.label !== '' ? catalog.label : catalog.name) : ''
    if (catalogName !== '') {
      if (run.name !== catalogName) run.name = catalogName
      return
    }
    const cached = titleCache.get(run.id)
    if (cached !== undefined && cached.title !== '' && run.name !== cached.title) run.name = cached.title
    void readTitle(run.id, true).then(title => {
      if (subagentCatalog.has(run.id) || subagentRuns.get(run.id) !== run || title === '' || run.name === title) return
      run.name = title
      publish({ kind: 'subagents', silent: true, ...subagentSnapshot() })
    }).catch(() => {})
  }

  /** Удалить самые старые завершённые запуски, если карта разрослась. */
  function trimSubagentRuns() {
    if (subagentRuns.size <= MAX_SUBAGENT_RUNS) return
    const finished = [...subagentRuns.values()]
      .filter(run => run.status !== 'running')
      .sort((a, b) => a.endedAt - b.endedAt)
    while (subagentRuns.size > MAX_SUBAGENT_RUNS && finished.length > 0) subagentRuns.delete(finished.shift().id)
  }

  /** Публичное представление запуска для ленты и карточки. */
  function publicSubagentRun(run) {
    return {
      id: run.id,
      name: run.name,
      parentId: run.parentId,
      depth: run.depth,
      status: run.status,
      waiting: run.waiting === true,
      startedAt: run.startedAt,
      endedAt: run.endedAt,
      durationMs: run.durationMs,
      model: run.model,
      provider: run.provider,
      reason: run.reason,
      message: run.message,
    }
  }

  /** Текущее состояние субагентов: счётчики и последние запуски для карточки. */
  function subagentSnapshot() {
    let active = 0
    for (const entry of turnStarts.values()) {
      if (entry.subagent === true) active += 1
    }
    const all = [...subagentRuns.values()]
    const activeRuns = all
      .filter(run => run.status === 'running')
      .sort((a, b) => Number(b.waiting) - Number(a.waiting) || b.startedAt - a.startedAt)
    const failedRuns = all
      .filter(run => run.status === 'failed')
      .sort((a, b) => b.endedAt - a.endedAt)
      .slice(0, MAX_SUBAGENT_FAILED)
    const doneRuns = all
      .filter(run => run.status === 'done')
      .sort((a, b) => b.endedAt - a.endedAt)
      .slice(0, MAX_SUBAGENT_DONE)
    return {
      active,
      completed: completedSubagents,
      runs: [...activeRuns, ...failedRuns, ...doneRuns].map(publicSubagentRun),
    }
  }
  /** Session id → cached title and the moment it was read. */
  const titleCache = new Map()
  /** Session id → moment the last lost turn error was published. */
  const lastErrors = new Map()
  /** Last pending-interaction scan and the moment it ran. */
  const pendingCache = { at: 0, value: [] }
  /** Pending keys already published as reminders. */
  const publishedPending = new Set()
  /** Live attention records, so a sweep does not repeat one the page already got. */
  const liveAttentions = []
  /** How the page wants a native card to look; default dark, top-right. */
  let nativePresentation = {
    enabled: true,
    gameMode: false,
    maxCards: 3,
    corner: 'top-right',
    durationMs: 6000,
    width: 384,
    labels: { open: 'Перейти', dismiss: 'Закрыть' },
    fonts: { family: 'Segoe UI', size: 13, weight: 400, italic: false },
    palette: {
      background: '#F21E1F24',
      foreground: '#F2F3F5',
      muted: '#9AA0A6',
      border: '#33FFFFFF',
      done: '#38C98A',
      attention: '#E8B341',
      error: '#E05B5B',
    },
  }
  /** Очередь появления: минимум 380 мс между карточками, чтобы анимации успевали. */
const nativeSpawnQueue = []
let nativeLastSpawnAt = 0
let nativeSpawnTimer = null

/** Live always-on-top cards, keyed by the page's token. */
  const nativeCards = new Map()
  /** Токены в порядке появления: последний — самый новый (нижний слот). */
  const nativeOrder = []
  let nativeOffset = 0

  /** Publish one record, waking every parked poll. */
  function publish(item) {
    sequence += 1
    const record = {
      id: sequence,
      at: Date.now(),
      kind: item.kind,
      sessionId: item.sessionId,
      sessionTitle: item.sessionTitle ?? '',
      reason: item.reason ?? '',
      tool: item.tool ?? '',
      question: item.question ?? '',
      message: item.message ?? '',
      durationMs: Number.isFinite(item.durationMs) && item.durationMs > 0 ? Math.round(item.durationMs) : 0,
      key: typeof item.key === 'string' ? item.key : '',
      reminder: item.reminder === true,
      sticky: item.sticky === true,
      action: typeof item.action === 'string' ? item.action : '',
      token: typeof item.token === 'string' ? item.token : '',
      nativeFallback: item.nativeFallback === true,
      latestVersion: typeof item.latestVersion === 'string' ? item.latestVersion : '',
      currentVersion: typeof item.currentVersion === 'string' ? item.currentVersion : '',
      subagent: item.subagent === true,
      agentTitle: typeof item.agentTitle === 'string' ? item.agentTitle : '',
      parentTitle: typeof item.parentTitle === 'string' ? item.parentTitle : '',
      parentSessionId: typeof item.parentSessionId === 'string' ? item.parentSessionId : '',
      active: Number.isFinite(item.active) ? Math.max(0, Math.floor(item.active)) : 0,
      completed: Number.isFinite(item.completed) ? Math.max(0, Math.floor(item.completed)) : 0,
      runs: Array.isArray(item.runs) ? item.runs.slice(0, MAX_SUBAGENT_RUNS) : [],
      // Внешнее уведомление от другого плагина: источник, тон, заголовок и действия.
      source: typeof item.source === 'string' ? item.source : '',
      tone: typeof item.tone === 'string' ? item.tone : '',
      title: typeof item.title === 'string' ? item.title : '',
      actions: Array.isArray(item.actions)
        ? item.actions
          .filter(action => action !== null && typeof action === 'object' && action.type === 'reload')
          .slice(0, PUSH_MAX_ACTIONS)
          .map(action => ({
            id: typeof action.id === 'string' && action.id !== '' ? action.id.slice(0, PUSH_MAX_ACTION_ID) : 'reload',
            label: typeof action.label === 'string' ? action.label.slice(0, PUSH_MAX_ACTION_LABEL) : '',
            type: 'reload',
          }))
        : [],
    }
    if (item.live === true && record.kind === 'attention') {
      liveAttentions.push({ sessionId: record.sessionId, reason: record.reason, at: record.at })
      if (liveAttentions.length > 100) liveAttentions.shift()
    }
    if (item.silent !== true) {
      void appendLog(record.kind ?? 'notice', true, [record.sessionTitle, record.tool, record.reason].filter(Boolean).join(' · ').slice(0, 120) || 'событие')
    }
    feed.push(record)
    if (feed.length > MAX_ITEMS) feed.splice(0, feed.length - MAX_ITEMS)
    const parked = [...waiters]
    waiters.clear()
    for (const wake of parked) wake()
    return record
  }

  // --- публичный приём уведомлений ----------------------------------------
  // Дедупликация и лимит лежат на диске: перезапуск хоста не должен
  // превращаться в повтор уже показанного уведомления.

  /** Состояние дедупликации и лимита по источникам. */
  let pushState = { dedupe: {}, throttle: {} }
  try {
    const stored = JSON.parse(readFileSync(pushStateFile(), 'utf8'))
    if (stored !== null && typeof stored === 'object' && !Array.isArray(stored)) {
      pushState = {
        dedupe: stored.dedupe !== null && typeof stored.dedupe === 'object' && !Array.isArray(stored.dedupe) ? stored.dedupe : {},
        throttle: stored.throttle !== null && typeof stored.throttle === 'object' && !Array.isArray(stored.throttle) ? stored.throttle : {},
      }
    }
  } catch {
    // файла ещё нет — приём начинается с чистого состояния
  }

  /** Сохранить состояние; сбой записи не должен ронять приём. */
  function savePushState() {
    try {
      mkdirSync(dirname(pushStateFile()), { recursive: true })
      writeFileSync(pushStateFile(), JSON.stringify(pushState) + '\n', 'utf8')
    } catch {
      // состояние восстановится по ленте при следующем приёме
    }
  }

  /** Одна строка истории: кто, что и как решил приём. */
  function recordPushHistory(entry) {
    try {
      const file = pushHistoryFile()
      mkdirSync(dirname(file), { recursive: true })
      let lines = []
      try {
        lines = readFileSync(file, 'utf8').split('\n').filter(line => line.trim() !== '')
      } catch {
        lines = []
      }
      lines.push(JSON.stringify(entry))
      if (lines.length > 500) lines = lines.slice(lines.length - 400)
      writeFileSync(file, lines.join('\n') + '\n', 'utf8')
    } catch {
      // история — необязательный журнал
    }
  }

  /**
   * Принять уведомление от любого плагина: проверка полей, дедупликация,
   * лимит источника, запись в историю и публикация в ленту для браузера.
   * `skipThrottle` — только для важного события самого dsh-notify (например,
   * «обновление установлено»), которое не должно теряться из-за лимита минуты.
   */
  function offerPush(payload, options = {}) {
    const checked = validatePush(payload)
    if (checked.ok !== true) {
      // В отчёт попадает и причина отказа, и то, от кого он пришёл.
      const raw = payload !== null && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
      recordPushHistory({
        at: new Date().toISOString(),
        status: 'invalid',
        error: checked.error,
        source: typeof raw.source === 'string' ? raw.source.slice(0, PUSH_MAX_SOURCE) : '',
        title: typeof raw.title === 'string' ? raw.title.slice(0, PUSH_MAX_TITLE) : '',
      })
      void appendLog('push', false, checked.error)
      return { ok: false, accepted: false, deduped: false, throttled: false, error: checked.error }
    }
    const push = checked.push
    let decision = decidePush(pushState, push)
    if (decision.throttled === true && options.skipThrottle === true) {
      // Доверенное собственное событие важнее лимита: принимаем и сдвигаем окно.
      const now = Date.now()
      if (push.dedupeKey !== '') pushState.dedupe[push.dedupeKey] = now
      pushState.throttle[push.source] = now
      decision = { ok: true, accepted: true, deduped: false, throttled: false }
    }
    savePushState()
    const status = decision.accepted === true ? 'accepted' : decision.deduped === true ? 'deduped' : 'throttled'
    recordPushHistory({
      at: new Date().toISOString(),
      status,
      source: push.source,
      tone: push.tone,
      title: push.title,
      message: push.message,
      dedupeKey: push.dedupeKey,
    })
    if (decision.accepted === true) {
      publish({
        kind: 'push',
        silent: true,
        source: push.source,
        tone: push.tone,
        title: push.title,
        message: push.message,
        key: push.dedupeKey,
        actions: push.actions,
      })
    }
    void appendLog('push', true, `${status}: ${push.source} · ${push.title}`.slice(0, 120))
    return decision
  }

  // --- self-update ---------------------------------------------------------
  // The profile installs this bundle from GitHub as a git dependency, which the
  // plugin manager only updates as a registry package. The Host half therefore
  // checks the repository itself, offers a newer release to the page and
  // replaces the package files on request; a restart applies the new code.

  const ownPackage = (() => {
    try {
      return JSON.parse(readFileSync(join(PACKAGE_DIR, 'package.json'), 'utf8'))
    } catch {
      return {}
    }
  })()
  const updateSource = updateSourceOf(ownPackage)
  /** Current self-update status; the page mirrors it. */
  const update = {
    status: 'idle',
    current: typeof ownPackage.version === 'string' ? ownPackage.version : '',
    latest: '',
    checkedAt: 0,
    error: '',
    installError: '',
    restartRequired: false,
  }
  /** Pending check, so two callers share one request. */
  let checkPromise
  /** Pending install, so two callers share one download. */
  let installPromise
  /** Versions already offered as a push plate, so one release is announced once. */
  const offeredVersions = new Set()

  /** A plain copy of the update status for the control route. */
  function updateSnapshot() {
    return {
      status: update.status,
      current: update.current,
      latest: update.latest,
      checkedAt: update.checkedAt,
      error: update.error,
      installError: update.installError,
      restartRequired: update.restartRequired,
      source: `${updateSource.owner}/${updateSource.repo}`,
    }
  }

  /** Raw file URL in the update repository. */
  function updateFileUrl(path) {
    return `https://raw.githubusercontent.com/${updateSource.owner}/${updateSource.repo}/${updateSource.branch}/${path}`
  }

  /** One update file as text, with a bounded wait. */
  async function fetchUpdateFile(path) {
    if (typeof fetch !== 'function') throw new Error('no fetch in this Host')
    const response = await fetch(updateFileUrl(path), {
      cache: 'no-store',
      signal: AbortSignal.timeout(UPDATE_TIMEOUT_MS),
      headers: { 'user-agent': 'dsh-notify-updater', accept: '*/*' },
    })
    if (response.ok !== true) throw new Error(`${path}: HTTP ${response.status}`)
    return await response.text()
  }

  /** Compare the installed version with GitHub, sharing one in-flight request. */
  async function runUpdateCheck() {
    if (update.status === 'installing' || update.restartRequired === true) return updateSnapshot()
    if (checkPromise !== undefined) return await checkPromise
    update.status = 'checking'
    update.error = ''
    checkPromise = (async () => {
      try {
        const text = await fetchUpdateFile('package.json')
        const remote = JSON.parse(text)
        const version = remote !== null && typeof remote === 'object' ? remote.version : undefined
        if (typeof version !== 'string' || parseVersion(version) === null) throw new Error('remote manifest has no version')
        update.latest = version
        update.checkedAt = Date.now()
        if (compareVersions(version, update.current) > 0) {
          update.status = 'available'
          if (!offeredVersions.has(version)) {
            offeredVersions.add(version)
            // Своё обновление идёт тем же каналом, что и чужие: серая плашка
            // с понятным текстом вместо отдельного тоста.
            offerPush({
              source: 'dsh-notify',
              tone: 'info',
              title: 'Доступно обновление dsh-notify',
              message: `Сейчас ${update.current}, доступна ${version}. Установить можно в «Настройки → Уведомления».`,
              dedupeKey: `dsh-notify-update:${version}`,
            })
          }
        } else {
          update.status = 'idle'
        }
      } catch (error) {
        update.error = errorText(error)
        update.checkedAt = Date.now()
        // A transient failure must not withdraw a release already offered.
        update.status = update.latest !== '' && compareVersions(update.latest, update.current) > 0 ? 'available' : 'error'
      } finally {
        checkPromise = undefined
      }
      return updateSnapshot()
    })()
    return await checkPromise
  }

  /** Replace one package file atomically, so a failed write cannot truncate it. */
  function writeUpdateBytes(path, bytes) {
    const target = join(PACKAGE_DIR, path)
    const temporary = `${target}.update-${process.pid}`
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(temporary, bytes)
    try {
      renameSync(temporary, target)
    } catch {
      writeFileSync(target, bytes)
      rmSync(temporary, { force: true })
    }
  }

  /** Download the release and replace the package files, rolling back on failure. */
  async function installUpdate() {
    if (installPromise !== undefined) return await installPromise
    installPromise = (async () => {
      try {
        if (update.status !== 'available') await runUpdateCheck()
        if (update.status !== 'available' || update.latest === '') return updateSnapshot()
        const target = update.latest
        update.status = 'installing'
        update.installError = ''
        const files = new Map()
        for (const path of UPDATE_FILES) files.set(path, await fetchUpdateFile(path))
        const manifest = JSON.parse(files.get('package.json'))
        if (manifest === null || typeof manifest !== 'object' || manifest.name !== 'dsh-notify') {
          throw new Error('downloaded package is not dsh-notify')
        }
        const version = typeof manifest.version === 'string' ? manifest.version : ''
        if (compareVersions(version, target) < 0) throw new Error('downloaded version is older than offered')
        if (String(files.get('index.js') ?? '').trim() === '' || String(files.get('client.js') ?? '').trim() === '') {
          throw new Error('downloaded package is incomplete')
        }
        // Keep every current file in memory until the new set is on disk.
        const previous = new Map()
        for (const path of UPDATE_FILES) {
          try {
            previous.set(path, readFileSync(join(PACKAGE_DIR, path)))
          } catch {
            previous.set(path, null)
          }
        }
        const written = []
        try {
          for (const path of UPDATE_FILES) {
            if (path === 'package.json') continue
            writeUpdateBytes(path, Buffer.from(String(files.get(path) ?? ''), 'utf8'))
            written.push(path)
          }
          // The manifest goes last: a half-written update must not claim a new version.
          writeUpdateBytes('package.json', Buffer.from(String(files.get('package.json')), 'utf8'))
          written.push('package.json')
          const stored = JSON.parse(readFileSync(join(PACKAGE_DIR, 'package.json'), 'utf8'))
          if (stored.version !== version) throw new Error('package.json did not persist')
        } catch (error) {
          for (const path of written.reverse()) {
            const old = previous.get(path)
            try {
              if (old === null || old === undefined) rmSync(join(PACKAGE_DIR, path), { force: true })
              else writeUpdateBytes(path, old)
            } catch {
              // Rolling back is best effort; the next update can repair the file.
            }
          }
          throw error
        }
        update.current = version
        update.latest = version
        update.status = 'installed'
        update.restartRequired = true
        update.checkedAt = Date.now()
        offeredVersions.add(version)
        // Установка завершена: та же плашка просит перезагрузить страницу.
        offerPush({
          source: 'dsh-notify',
          tone: 'success',
          title: 'Обновление dsh-notify установлено',
          message: `Версия ${version} скачана. Перезагрузите страницу, чтобы загрузить новый код.`,
          dedupeKey: `dsh-notify-installed:${version}`,
          actions: [{ id: 'reload', label: 'Перезагрузить', type: 'reload' }],
        }, { skipThrottle: true })
      } catch (error) {
        update.installError = errorText(error)
        update.status = update.latest !== '' && compareVersions(update.latest, update.current) > 0 ? 'available' : 'error'
        if (update.status === 'error') update.error = update.installError
      } finally {
        installPromise = undefined
      }
      return updateSnapshot()
    })()
    return await installPromise
  }

  /** The Session store, when this composition mounts one. */
  function sessionOf(sessionId) {
    const store = ctx.get('sessions')
    if (store === undefined || typeof store.get !== 'function') return undefined
    try {
      return store.get(sessionId)
    } catch {
      return undefined
    }
  }

  /** A delegated child finishing is not the task the person started. */
  function isSubagent(sessionId) {
    const session = sessionOf(sessionId)
    const header = session === null || session === undefined ? undefined : session.header
    return header !== undefined && header !== null && header.origin === 'subagent'
  }

  /** Latest log-backed title for a Session, cached for a minute. */
  async function readTitle(sessionId, fresh = false) {
    const cached = titleCache.get(sessionId)
    const now = Date.now()
    if (!fresh && cached !== undefined && now - cached.at < TITLE_TTL_MS) return cached.title
    const query = ctx.get('sessionQuery')
    if (query === undefined || typeof query.readTitleSnapshots !== 'function') return ''
    try {
      const [observation] = await query.readTitleSnapshots([sessionId])
      let title = ''
      if (observation !== null && typeof observation === 'object' && observation.status === 'fulfilled') {
        const value = observation.value
        const snapshot = value !== null && typeof value === 'object' ? value.title : undefined
        if (snapshot !== null && typeof snapshot === 'object' && typeof snapshot.title === 'string') {
          title = clip(snapshot.title, 120)
        }
      }
      titleCache.set(sessionId, { at: now, title })
      return title
    } catch {
      return ''
    }
  }

  /** Attach the Session title, then publish; a title failure or a slow read must never hide the notice. */
  function announce(draft) {
    // Завершение субагента: отдельная запись с именем агента и родительской сессией.
    const noticeSession = sessionOf(draft.sessionId)
    const noticeHeader = noticeSession === null || noticeSession === undefined ? undefined : noticeSession.header
    if (noticeHeader !== undefined && noticeHeader !== null && noticeHeader.origin === 'subagent') {
      const parentSessionId = typeof noticeHeader.parentSession === 'string' ? noticeHeader.parentSession : ''
      void Promise.all([
        readTitle(draft.sessionId),
        parentSessionId === '' ? Promise.resolve('') : readTitle(parentSessionId),
      ]).then(([agentTitle, parentTitle]) => {
        publish({ ...draft, sessionTitle: agentTitle, subagent: true, agentTitle, parentTitle, parentSessionId })
      }).catch(() => {
        publish({ ...draft, subagent: true })
      })
      return
    }
    const cached = titleCache.get(draft.sessionId)
    if (cached !== undefined) {
      publish({ ...draft, sessionTitle: cached.title })
      return
    }
    const pendingTitle = readTitle(draft.sessionId)
    void Promise.race([
      pendingTitle.then(title => ({ title })),
      new Promise(resolve => setTimeout(() => resolve({ title: '' }), TITLE_WAIT_MS)),
    ]).then(result => {
      publish({ ...draft, sessionTitle: result.title })
    }).catch(() => {
      publish(draft)
    })
  }

  // A turn that finishes is the "task done" signal; its reason decides between
  // the green toast and the red one, so nothing here guesses from agent status.
  ctx.on('session/event', (session, event) => {
    if (session === undefined || session === null || event === null || typeof event !== 'object') return
    const header = session.header
    if (header === undefined || header === null) return
    const isAgent = header.origin === 'subagent'
    const sessionId = header.id
    if (typeof sessionId !== 'string') return
    if (event.type === 'subagent/catalog') {
      // Родитель объявляет дочернюю сессию: label — человеческое имя задачи,
      // name — её короткий идентификатор. У сессий субагентов заголовка нет.
      const data = event.data
      if (data === null || typeof data !== 'object' || typeof data.childId !== 'string' || data.childId === '') return
      const label = typeof data.label === 'string' ? clip(data.label, 120) : ''
      const name = typeof data.name === 'string' ? clip(data.name, 120) : ''
      subagentCatalog.delete(data.childId)
      subagentCatalog.set(data.childId, { label, name })
      if (subagentCatalog.size > 200) {
        const oldest = subagentCatalog.keys().next()
        if (!oldest.done) subagentCatalog.delete(oldest.value)
      }
      const run = subagentRuns.get(data.childId)
      const next = label !== '' ? label : name
      if (run !== undefined && next !== '' && run.name !== next) {
        run.name = next
        publish({ kind: 'subagents', silent: true, ...subagentSnapshot() })
      }
      return
    }
    if (isAgent) {
      // События субагента не показываем тостами, но по ним обновляем карточку:
      // модель из запроса, ожидание подтверждения и вложенные субагенты.
      if (event.type === 'request/context' || event.type === 'request/header') {
        const data = event.data
        const config = event.type === 'request/context'
          ? data
          : (data !== null && typeof data === 'object' && data.header !== null && typeof data.header === 'object'
              ? data.header.config
              : undefined)
        const model = config !== null && typeof config === 'object' && typeof config.model === 'string' ? config.model : ''
        const provider = config !== null && typeof config === 'object' && typeof config.provider === 'string' ? config.provider : ''
        const run = subagentRuns.get(sessionId)
        if (run !== undefined && model !== '' && (run.model !== clip(model, 80) || run.provider !== clip(provider, 40))) {
          run.model = clip(model, 80)
          run.provider = clip(provider, 40)
          publish({ kind: 'subagents', silent: true, ...subagentSnapshot() })
        }
        return
      }
      if (event.type === 'approval/asked' || event.type === 'approval/decided') {
        const run = subagentRuns.get(sessionId)
        const waiting = event.type === 'approval/asked'
        if (run !== undefined && run.waiting !== waiting) {
          run.waiting = waiting
          publish({ kind: 'subagents', silent: true, ...subagentSnapshot() })
        }
        return
      }
      if (event.type === 'tool/call') {
        const data = event.data
        const run = subagentRuns.get(sessionId)
        if (data !== null && typeof data === 'object' && data.name === 'ask_user_question'
          && run !== undefined && run.waiting !== true) {
          run.waiting = true
          publish({ kind: 'subagents', silent: true, ...subagentSnapshot() })
        }
        return
      }
      if (event.type === 'tool/result') {
        const run = subagentRuns.get(sessionId)
        if (run !== undefined && run.waiting === true) {
          run.waiting = false
          publish({ kind: 'subagents', silent: true, ...subagentSnapshot() })
        }
        return
      }
      if (event.type !== 'turn/end' && event.type !== 'turn/start') return
    }
    // The person is asked at the moment the audit event (or the ask_user_question
    // call) is committed; a short grace period keeps auto-rejected approvals quiet.
    if (event.type === 'approval/asked') {
      const data = event.data
      const id = data !== null && typeof data === 'object' && typeof data.id === 'string' ? data.id : undefined
      if (id !== undefined) {
        scheduleAttention(`approval:${id}`, {
          kind: 'attention',
          sessionId,
          reason: 'approval',
          tool: clip(String(data.toolName ?? ''), 60),
        }, 1_200)
      }
      return
    }
    if (event.type === 'approval/decided') {
      const data = event.data
      if (data !== null && typeof data === 'object' && typeof data.id === 'string') cancelAttention(`approval:${data.id}`)
      return
    }
    if (event.type === 'tool/call') {
      const data = event.data
      if (data !== null && typeof data === 'object' && data.name === 'ask_user_question') {
        const callId = typeof data.callId === 'string' ? data.callId : `seq:${event.seq}`
        scheduleAttention(`question:${callId}`, {
          kind: 'attention',
          sessionId,
          reason: 'question',
          question: clip(questionText(data.arguments), 200),
        }, 800)
      }
      return
    }
    if (event.type === 'tool/result') {
      const data = event.data
      const message = data !== null && typeof data === 'object' ? data.message : undefined
      const callId = message !== null && message !== undefined && typeof message === 'object' ? message.toolCallId : undefined
      if (typeof callId === 'string') cancelAttention(`question:${callId}`)
      return
    }
    if (event.type === 'turn/start') {
      const data = event.data
      const turn = data !== null && typeof data === 'object' ? data.turn : undefined
      const at = Number.isFinite(event.time) && event.time > 0 ? Number(event.time) : Date.now()
      turnStarts.set(sessionId, { at, turn, subagent: isAgent })
      if (turnStarts.size > 200) {
        const oldest = turnStarts.keys().next()
        if (!oldest.done) turnStarts.delete(oldest.value)
      }
      // Индикатор «субагенты: N работают» обновляется сразу.
      if (isAgent) {
        const prev = subagentRuns.get(sessionId)
        const parentId = typeof header.parentSession === 'string' ? header.parentSession : ''
        const depth = Number.isFinite(header.delegationDepth) ? Math.max(1, Math.floor(header.delegationDepth)) : 1
        const cachedTitle = titleCache.get(sessionId)
        const catalog = subagentCatalog.get(sessionId)
        const catalogName = catalog !== undefined ? (catalog.label !== '' ? catalog.label : catalog.name) : ''
        const run = {
          id: sessionId,
          name: catalogName !== ''
            ? catalogName
            : (prev !== undefined && prev.name !== '' ? prev.name : (cachedTitle !== undefined ? cachedTitle.title : '')),
          parentId,
          depth,
          status: 'running',
          waiting: false,
          startedAt: at,
          endedAt: 0,
          durationMs: 0,
          model: prev !== undefined ? prev.model : '',
          provider: prev !== undefined ? prev.provider : '',
          reason: '',
          message: '',
        }
        subagentRuns.set(sessionId, run)
        trimSubagentRuns()
        refreshSubagentName(run)
        publish({ kind: 'subagents', silent: true, ...subagentSnapshot() })
      }
      return
    }
    if (event.type !== 'turn/end') return
    const data = event.data
    const reason = data !== null && typeof data === 'object' ? data.reason : undefined
    const kind = reason !== null && reason !== undefined && typeof reason.kind === 'string' ? reason.kind : 'completed'
    const started = turnStarts.get(sessionId)
    turnStarts.delete(sessionId)
    const endedAt = Number.isFinite(event.time) && event.time > 0 ? Number(event.time) : Date.now()
    if (isAgent) {
      completedSubagents += 1
      saveSubagentState()
      const run = subagentRuns.get(sessionId)
      if (run !== undefined) {
        run.endedAt = endedAt
        run.durationMs = started !== undefined && Number.isFinite(event.time)
          ? Math.max(0, endedAt - started.at)
          : Math.max(0, endedAt - run.startedAt)
        run.waiting = false
        if (kind === 'completed') {
          run.status = 'done'
          run.reason = ''
          run.message = ''
        } else if (kind === 'error') {
          run.status = 'failed'
          run.reason = 'error'
          run.message = clip(errorText(reason !== null && typeof reason === 'object' ? reason.error : undefined), 160)
        } else if (kind === 'max-tokens') {
          run.status = 'failed'
          run.reason = 'max-tokens'
          run.message = ''
        } else if (kind === 'aborted') {
          run.status = 'failed'
          run.reason = 'aborted'
          run.message = ''
        } else if (kind === 'blocked') {
          run.status = 'failed'
          run.reason = 'blocked'
          run.message = ''
        } else {
          run.status = 'failed'
          run.reason = 'interrupted'
          run.message = ''
        }
        refreshSubagentName(run)
      }
      publish({ kind: 'subagents', silent: true, ...subagentSnapshot() })
    }
    const durationMs = started !== undefined && Number.isFinite(event.time)
      ? Math.max(0, Number(event.time) - started.at)
      : 0
    if (kind === 'completed') {
      announce({ kind: 'done', sessionId, durationMs })
      return
    }
    if (kind === 'error') {
      lastErrors.set(sessionId, Date.now())
      announce({
        kind: 'error',
        sessionId,
        durationMs,
        reason: 'turn-error',
        message: errorText(reason.error),
      })
      return
    }
    if (kind === 'max-tokens') {
      announce({ kind: 'error', sessionId, durationMs, reason: 'max-tokens' })
      return
    }
    if (kind === 'blocked') {
      announce({ kind: 'attention', sessionId, reason: 'blocked' })
    }
  })

  // Errors outside a durable turn position still deserve the red toast; the
  // dedupe window keeps one failure from being announced twice.
  ctx.on('agent/error', payload => {
    if (payload === null || typeof payload !== 'object') return
    const agent = payload.agent
    const sessionId = agent !== null && agent !== undefined ? agent.id : undefined
    if (typeof sessionId !== 'string' || isSubagent(sessionId)) return
    const now = Date.now()
    const previous = lastErrors.get(sessionId)
    if (previous !== undefined && now - previous < ERROR_DEDUPE_MS) return
    lastErrors.set(sessionId, now)
    if (lastErrors.size > 500) lastErrors.clear()
    announce({ kind: 'error', sessionId, reason: 'agent-error', message: errorText(payload.error) })
  })

  /** Pending "a person must act" notices, cancelled when the interaction settles at once. */
  const attentionTimers = new Map()

  /** Announce an interaction only if it is still waiting after a short grace period. */
  function scheduleAttention(key, draft, delay) {
    cancelAttention(key)
    const timer = setTimeout(() => {
      attentionTimers.delete(key)
      announce({ ...draft, live: true })
    }, delay)
    attentionTimers.set(key, timer)
  }

  function cancelAttention(key) {
    const timer = attentionTimers.get(key)
    if (timer === undefined) return
    clearTimeout(timer)
    attentionTimers.delete(key)
  }

  ctx.effect(() => () => {
    for (const timer of attentionTimers.values()) clearTimeout(timer)
    attentionTimers.clear()
  }, 'notify: attention timers')

  /** Whether this Host can draw an always-on-top card on this platform. */
  function nativeSupported() {
    return process.platform === 'win32' && existsSync(NATIVE_SCRIPT)
  }

  /** Keep only what the companion can render, with bounded numbers and colors. */
  function sanitizePresentation(value) {
    const base = nativePresentation
    if (value === null || typeof value !== 'object') return base
    const corners = ['top-right', 'top-left', 'bottom-right', 'bottom-left']
    const labels = value.labels !== null && typeof value.labels === 'object' ? value.labels : {}
    const next = {
      enabled: value.enabled !== false,
      gameMode: value.gameMode === true,
      corner: corners.includes(value.corner) ? value.corner : base.corner,
      maxCards: Number.isFinite(value.maxCards) ? Math.max(1, Math.min(8, Math.round(value.maxCards))) : base.maxCards,
      durationMs: Number.isFinite(value.durationMs) ? Math.max(0, Math.min(60_000, Math.round(value.durationMs))) : base.durationMs,
      width: Number.isFinite(value.width) ? Math.max(260, Math.min(560, Math.round(value.width))) : base.width,
      labels: {
        open: clip(String(labels.open ?? base.labels.open), 24),
        dismiss: clip(String(labels.dismiss ?? base.labels.dismiss), 24),
      },
      fonts: {
        family: clip(String(value.fonts?.family ?? base.fonts.family), 48),
        size: Number.isFinite(value.fonts?.size) ? Math.max(9, Math.min(24, Math.round(value.fonts.size))) : base.fonts.size,
        weight: value.fonts?.weight === 600 ? 600 : 400,
        italic: value.fonts?.italic === true,
      },
      palette: { ...base.palette },
    }
    const palette = value.palette
    if (palette !== null && typeof palette === 'object') {
      for (const key of ['background', 'foreground', 'muted', 'border', 'done', 'attention', 'error']) {
        const raw = palette[key]
        if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/u.test(raw)) next.palette[key] = raw
      }
    }
    return next
  }

  /** Ask the Windows companion to draw one card above every other application. */
  function showNativeCard(request) {
    if (!nativeSupported() || nativePresentation.enabled !== true || nativePresentation.gameMode === true) return false
    // Появление с шагом: карточки не выскакивают пачкой и анимации успевают доиграть.
    const queueNow = Date.now()
    if (queueNow - nativeLastSpawnAt < 380) {
      nativeSpawnQueue.push(request)
      if (nativeSpawnTimer === null) {
        nativeSpawnTimer = setTimeout(() => {
          nativeSpawnTimer = null
          const next = nativeSpawnQueue.shift()
          if (next !== undefined) showNativeCard(next)
        }, 380 - (queueNow - nativeLastSpawnAt))
      }
      return true
    }
    nativeLastSpawnAt = queueNow
    if (nativeSpawnQueue.length > 0 && nativeSpawnTimer === null) {
      nativeSpawnTimer = setTimeout(() => {
        nativeSpawnTimer = null
        const next = nativeSpawnQueue.shift()
        if (next !== undefined) showNativeCard(next)
      }, 380)
    }
    const title = clip(String(request.title ?? ''), 120)
    const sessionIdForCard = typeof request.sessionId === 'string' && request.sessionId !== '' ? request.sessionId : 'title:' + title
    if (title === '') return false
    const kind = request.kind === 'attention' || request.kind === 'error' ? request.kind : 'done'
    const palette = nativePresentation.palette
    const foreground = palette.foreground
    const tail = foreground.length === 9 ? foreground.slice(-6) : 'F2F3F5'
    const token = typeof request.token === 'string' && request.token !== '' ? request.token : `n${Date.now()}`
    /** The page's own title, for recognizing its browser window when the app is closed. */
    const windowTitle = typeof request.windowTitle === 'string' ? request.windowTitle.trim().slice(0, 160) : ''
    const when = request.record !== null && typeof request.record === "object" && Number.isFinite(request.record.at) ? new Date(request.record.at) : new Date()
    const clock = String(when.getHours()).padStart(2, "0") + ":" + String(when.getMinutes()).padStart(2, "0")
    const stamp = String(when.getHours()).padStart(2, "0") + ":" + String(when.getMinutes()).padStart(2, "0") + " · " + String(when.getDate()).padStart(2, "0") + "." + String(when.getMonth() + 1).padStart(2, "0") + "." + when.getFullYear()
    // Новая карточка той же сессии заменяет старую; остальные опускаются.
    if (sessionIdForCard !== '') killNativeCards(sessionIdForCard)
    const payload = {
      title,
      kind,
      clock,
      stamp,
      startedAt: Date.now(),
      subtitle: clip(String(request.subtitle ?? request.meta ?? ""), 160),
      theme: request.theme === "light" ? "light" : "dark",
      muteLabel: clip(String(request.muteLabel ?? ""), 60),
      mutedUntil: Number.isFinite(request.mutedUntil) ? request.mutedUntil : 0,
      muteMinutesLabel: clip(String(request.muteMinutesLabel ?? ""), 30),
      unmuteLabel: clip(String(request.unmuteLabel ?? ""), 40),
      elapsedPrefix: clip(String(request.elapsedPrefix ?? ""), 30),
      subagent: request.subagent === true,
      subagentAccent: /^#[0-9A-Fa-f]{6}$/.test(String(request.subagentAccent ?? "")) ? String(request.subagentAccent) : "#5AA7FF",
      kindLabel: clip(String(request.kindLabel ?? ""), 24),
      kindAccent: /^#[0-9A-Fa-f]{6}$/.test(String(request.kindAccent ?? "")) ? String(request.kindAccent) : "",
      body: clip(String(request.body ?? ''), 200),
      meta: clip(String(request.meta ?? ''), 120),
      windowTitle,
      accent: palette[kind],
      background: palette.background,
      foreground,
      muted: palette.muted,
      border: palette.border,
      closeBackground: `#26${tail}`,
      closeHoverBackground: `#4D${tail}`,
      openLabel: nativePresentation.labels.open,
      dismissLabel: nativePresentation.labels.dismiss,
      fontFamily: nativePresentation.fonts.family,
      bodySize: nativePresentation.fonts.size,
      titleSize: Math.round(nativePresentation.fonts.size * 1.08 * 10) / 10,
      metaSize: Math.round(nativePresentation.fonts.size * 0.86 * 10) / 10,
      weight: nativePresentation.fonts.weight,
      italic: nativePresentation.fonts.italic,
      corner: nativePresentation.corner,
      slot: 0,
      width: nativePresentation.width,
      durationMs: nativePresentation.durationMs,
    }
    nativeOffset += 1
    const safeToken = token.replace(/[^a-zA-Z0-9._-]/gu, '')
    const actionFile = join(tmpdir(), 'dsh-notify', `${safeToken}.action`)
    const layoutFile = join(tmpdir(), 'dsh-notify', `${safeToken}.layout`)
    try {
      mkdirSync(join(tmpdir(), 'dsh-notify'), { recursive: true })
      rmSync(actionFile, { force: true })
      rmSync(layoutFile, { force: true })
    } catch {
      // The exit code still carries the click.
    }
    payload.actionFile = actionFile
    payload.layoutFile = layoutFile
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64')
    let child
    try {
      child = spawn('powershell.exe', [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-STA',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        NATIVE_SCRIPT,
        '-PayloadBase64',
        encoded,
      ], { windowsHide: true, stdio: 'ignore' })
    } catch {
      return false
    }
    const sessionId = typeof request.sessionId === 'string' ? request.sessionId : ''
    const entry = {
      child,
      sessionId,
      matchKey: sessionId !== '' ? sessionId : 'title:' + title,
      actionFile,
      layoutFile,
      record: request.record !== null && typeof request.record === 'object' ? request.record : null,
    }
    nativeCards.set(token, entry)
    nativeOrder.push(token)
    // Повторяем раскладку чуть позже: карточка могла ещё не успеть открыться.
    for (const delay of [120, 350, 650, 1000, 1500, 2200]) setTimeout(() => nativeSlots(), delay)
    // Не больше, чем влезает на экран: старейшие закрываем.
    while (nativeOrder.length > nativePresentation.maxCards) {
      const oldest = nativeOrder.shift()
      const oldEntry = oldest === undefined ? undefined : nativeCards.get(oldest)
      if (oldest !== undefined && oldEntry !== undefined) {
        nativeCards.delete(oldest)
        try { oldEntry.child.kill() } catch { /* уже закрыта */ }
        try { rmSync(oldEntry.actionFile, { force: true }) } catch { /* best effort */ }
        try { rmSync(oldEntry.layoutFile, { force: true }) } catch { /* best effort */ }
      }
    }
    nativeSlots()
    if (nativeCards.size > MAX_NATIVE_CARDS) {
      const oldestKey = nativeCards.keys().next().value
      if (oldestKey !== undefined && oldestKey !== token) {
        const oldest = nativeCards.get(oldestKey)
        nativeCards.delete(oldestKey)
        try {
          oldest.child.kill()
        } catch {
          // Already gone.
        }
      }
    }
    child.on('error', () => {
      if (nativeCards.get(token) === entry) nativeCards.delete(token)
    })
    child.on('exit', code => {
      if (nativeCards.get(token) === entry) nativeCards.delete(token)
      let action = ''
      try {
        action = readFileSync(actionFile, 'utf8').trim()
      } catch {
        action = ''
      }
      try {
        rmSync(actionFile, { force: true })
      } catch {
        // Best effort.
      }
      if (action === 'open' || code === 10) {
        // The person pressed "open": focus the app window (done by the companion)
        // and let the page open the chat.
        publish({ kind: 'action', action: 'open', sessionId, token })
      } else if (action === 'mute') {
        publish({ kind: 'action', action: 'mute', sessionId, token })
      } else if (action === 'unmute') {
        publish({ kind: 'action', action: 'unmute', sessionId, token })
      } else if (code === 2 && entry.record !== null) {
        // The companion could not build the card; fall back to the in-app toast.
        publish({ ...entry.record, nativeFallback: true })
      }
    })
    return true
  }

  /** Пересчитать слоты и разослать команды перемещения всем живым карточкам. */
  function nativeSlots() {
    const total = nativeOrder.length
    for (let index = 0; index < total; index += 1) {
      const entry = nativeCards.get(nativeOrder[index])
      if (entry === undefined) continue
      const slot = total - 1 - index
      try {
        writeFileSync(entry.layoutFile, 'slot:' + slot, 'utf8')
      } catch {
        // карточка уже закрылась
      }
    }
  }

  /** Close native cards, for one Session or (with no argument) every card. */
  function killNativeCards(sessionId) {
    for (const [token, entry] of nativeCards) {
      if (sessionId !== undefined && sessionId !== '' && entry.sessionId !== sessionId && entry.matchKey !== sessionId) continue
      nativeCards.delete(token)
      try {
        entry.child.kill()
      } catch {
        // Already gone.
      }
      try {
        rmSync(entry.actionFile, { force: true })
        rmSync(entry.layoutFile, { force: true })
      } catch {
        // Best effort.
      }
    }
    for (let index = nativeOrder.length - 1; index >= 0; index -= 1) {
      if (nativeCards.has(nativeOrder[index]) === false) nativeOrder.splice(index, 1)
    }
    nativeSlots()
  }

  ctx.effect(() => () => killNativeCards(), 'notify: native cards')

  /** Records newer than one consumer cursor. */
  function collect(cursor) {
    const items = []
    for (const item of feed) if (item.id > cursor) items.push(item)
    return { items, cursor: sequence, reset: false, epoch }
  }

  /** Resolve after a delay with a fixed value; bounds a read that must not delay a notice. */
  function after(ms, value) {
    return new Promise(resolve => setTimeout(() => resolve(value), ms))
  }

  /** One committed event's payload, or an empty object when it cannot be read. */
  async function readEventData(query, sessionId, seq) {
    try {
      const window = await query.readEvent({ sessionId, seq, before: 0, after: 0 })
      const target = window !== null && typeof window === 'object' ? window.target : undefined
      const data = target !== null && typeof target === 'object' ? target.data : undefined
      return data !== null && typeof data === 'object' ? data : {}
    } catch {
      return {}
    }
  }

  /** The question text carried by an `ask_user_question` call's arguments. */
  function questionText(argumentsJson) {
    if (typeof argumentsJson !== 'string' || argumentsJson === '') return ''
    try {
      const parsed = JSON.parse(argumentsJson)
      const first = parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.questions) ? parsed.questions[0] : undefined
      return first !== null && typeof first === 'object' && typeof first.question === 'string' ? first.question : ''
    } catch {
      return ''
    }
  }

  /**
   * Interactions a live Session is still waiting on, folded from its committed log.
   * A turn that already ended cannot be waiting, so only records after its last
   * `turn/end` count; a decision or a result settles the interaction.
   */
  async function scanPending() {
    const store = ctx.get('sessions')
    const query = ctx.get('sessionQuery')
    if (store === undefined || query === undefined) return []
    if (typeof store.list !== 'function' || typeof query.listEvents !== 'function') return []
    let sessions
    try {
      sessions = store.list()
    } catch {
      return []
    }
    const found = []
    for (const session of sessions) {
      const header = session === null || session === undefined ? undefined : session.header
      if (header === undefined || header === null || header.origin === 'subagent') continue
      try {
        const records = await query.listEvents(header.id)
        if (!Array.isArray(records)) continue
        let lastEnd = -1
        for (const record of records) {
          if (record !== null && record !== undefined && record.type === 'turn/end' && Number(record.seq) > lastEnd) {
            lastEnd = Number(record.seq)
          }
        }
        let approval
        for (const record of records) {
          if (record !== null && record !== undefined && record.type === 'approval/asked' && Number(record.seq) > lastEnd) {
            approval = record
          }
        }
        if (approval !== undefined) {
          const decided = records.some(record =>
            record !== null && record !== undefined
            && record.type === 'approval/decided'
            && Number(record.seq) > Number(approval.seq))
          if (!decided) {
            const detail = await readEventData(query, header.id, approval.seq)
            found.push({
              key: `approval:${String(detail.id ?? approval.seq)}`,
              kind: 'attention',
              sessionId: header.id,
              reason: 'approval',
              tool: clip(String(detail.toolName ?? ''), 60),
              at: Number(approval.time) || Date.now(),
            })
          }
        }
        let call
        for (const record of records) {
          if (record !== null && record !== undefined && record.type === 'tool/call' && Number(record.seq) > lastEnd) {
            call = record
          }
        }
        if (call !== undefined) {
          const detail = await readEventData(query, header.id, call.seq)
          const answered = records.some(record =>
            record !== null && record !== undefined
            && record.type === 'tool/result'
            && Number(record.seq) > Number(call.seq))
          if (!answered && detail.name === 'ask_user_question') {
            found.push({
              key: `question:${String(detail.callId ?? call.seq)}`,
              kind: 'attention',
              sessionId: header.id,
              reason: 'question',
              question: clip(questionText(detail.arguments), 200),
              at: Number(call.time) || Date.now(),
            })
          }
        }
      } catch {
        // One unreadable Session must not hide the others.
      }
    }
    return found
  }

  /** A reminder-as-record for an interaction that is still waiting. */
  async function pendingSnapshot() {
    const now = Date.now()
    if (now - pendingCache.at < PENDING_TTL_MS) return pendingCache.value
    let found = []
    try {
      found = await scanPending()
    } catch {
      found = []
    }
    const reminders = []
    for (const item of found) {
      let title = ''
      try {
        title = await Promise.race([readTitle(item.sessionId), after(TITLE_WAIT_MS, '')])
      } catch {
        title = ''
      }
      reminders.push({
        key: item.key,
        kind: 'attention',
        sessionId: item.sessionId,
        sessionTitle: title,
        reason: item.reason,
        tool: item.tool ?? '',
        question: item.question ?? '',
        message: '',
        durationMs: 0,
        at: item.at,
        reminder: true,
        sticky: true,
      })
    }
    pendingCache.at = Date.now()
    pendingCache.value = reminders
    return reminders
  }

  /** Whether a live notice already covered this pending interaction. */
  function announcedLive(item) {
    return liveAttentions.some(entry =>
      entry.sessionId === item.sessionId
      && entry.reason === item.reason
      && Math.abs(entry.at - item.at) < 15_000)
  }

  /** Publish one reminder for every interaction that is still waiting. */
  async function refreshPending() {
    let reminders = []
    try {
      reminders = await pendingSnapshot()
    } catch {
      return
    }
    for (const item of reminders) {
      if (publishedPending.has(item.key)) continue
      publishedPending.add(item.key)
      if (publishedPending.size > 500) publishedPending.clear()
      if (announcedLive(item)) continue
      publish({ ...item, reminder: true, sticky: true })
    }
  }

  /** Park until the next publish, the client leaves, the hold expires, or the plugin unloads. */
  function waitForChange(signal) {
    return new Promise(resolve => {
      let timer
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        waiters.delete(finish)
        if (timer !== undefined) clearTimeout(timer)
        if (signal !== undefined && signal !== null) signal.removeEventListener('abort', finish)
        lifetime.signal.removeEventListener('abort', finish)
        resolve()
      }
      waiters.add(finish)
      timer = setTimeout(finish, HOLD_MS)
      if (signal !== undefined && signal !== null && signal.aborted === true) {
        finish()
        return
      }
      if (signal !== undefined && signal !== null) signal.addEventListener('abort', finish, { once: true })
      lifetime.signal.addEventListener('abort', finish, { once: true })
    })
  }

  /** Serve one long-poll: baseline plus waiting interactions without a cursor, otherwise everything after it. */
  async function serve(request) {
    const url = new URL(request.url)
    const rawCursor = url.searchParams.get('cursor')
    if (rawCursor === null) {
      const pending = await pendingSnapshot()
      return jsonResponse({
        items: [],
        pending: pending.filter(item => !announcedLive(item)),
        cursor: sequence,
        reset: false,
        epoch,
        subagents: subagentSnapshot(),
      })
    }
    const cursor = Number(rawCursor)
    if (!Number.isFinite(cursor) || cursor < 0 || cursor > sequence) {
      return jsonResponse({ items: [], cursor: sequence, reset: true, epoch, subagents: subagentSnapshot() })
    }
    const oldest = feed.length > 0 ? feed[0].id : sequence + 1
    if (cursor > 0 && cursor < oldest - 1) {
      return jsonResponse({ items: [], cursor: sequence, reset: true, epoch, subagents: subagentSnapshot() })
    }
    let batch = collect(cursor)
    if (batch.items.length === 0 && url.searchParams.get('hold') !== '0') {
      await waitForChange(request.signal)
      batch = collect(cursor)
    }
    return jsonResponse({ ...batch, subagents: subagentSnapshot() })
  }

  // Настройки живут в профиле, а не в localStorage: порт DSH меняется при
  // каждом запуске, и вместе с ним терялись бы все переключатели.
  ctx.effect(() => ctx.connection.fetch.register({
    path: SETTINGS_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async request => {
      let body
      try {
        body = await request.json()
      } catch {
        body = null
      }
      const file = settingsFile()
      if (body !== null && typeof body === 'object' && typeof body.settings === 'object' && body.settings !== null) {
        try {
          mkdirSync(dirname(file), { recursive: true })
          writeFileSync(file, JSON.stringify(body.settings, null, 2) + '\n', 'utf8')
        } catch (error) {
          return jsonResponse({ ok: false, message: String(error?.message ?? error) })
        }
        return jsonResponse({ ok: true, settings: body.settings })
      }
      try {
        return jsonResponse({ ok: true, settings: JSON.parse(readFileSync(file, 'utf8')) })
      } catch {
        return jsonResponse({ ok: true, settings: null })
      }
    },
  }), 'notify: settings route')

  ctx.effect(() => ctx.connection.fetch.register({
    path: FEED_PATH,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: serve,
  }), 'notify: long-poll feed')

  // The page owns presentation and decides when a card is needed; this route
  // syncs its palette and asks the companion to draw or close a card.
  ctx.effect(() => ctx.connection.fetch.register({
    path: CONTROL_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async request => {
      let body
      try {
        body = await request.json()
      } catch {
        body = null
      }
      if (body === null || typeof body !== 'object') return jsonResponse({ ok: false })
      if (body.type === 'presentation') {
        nativePresentation = sanitizePresentation(body.value)
        return jsonResponse({ ok: true, native: nativeSupported() })
      }
      if (body.type === 'dismiss') {
        killNativeCards(typeof body.sessionId === 'string' ? body.sessionId : '')
        return jsonResponse({ ok: true })
      }
      if (body.type === 'native') {
        return jsonResponse({ ok: showNativeCard(body), native: nativeSupported() })
      }
      // Self-update: the page reads the status, asks for a check, or installs.
      if (body.type === 'client-toast') {
        void appendLog('client-toast', true, String(body.kind ?? '') + ' · ' + String(body.title ?? '').slice(0, 40))
        return jsonResponse({ ok: true })
      }
      if (body.type === 'test-toast') {
        // Диагностика: показать тестовую плашку по запросу.
        publish({
          kind: 'done',
          sessionId: 'test-session',
          sessionTitle: 'Проверка уведомлений',
          reason: '',
          message: 'Если вы видите эту плашку и слышите звук — всё работает.',
          durationMs: 0,
          sticky: true,
        })
        return jsonResponse({ ok: true })
      }
      if (body.type === 'client-start') {
        // Клиентская часть уведомлений загрузилась — фиксируем в журнале.
        void appendLog('client-start', true, 'клиент уведомлений запущен')
        return jsonResponse({ ok: true })
      }
      if (body.type === 'update/state') {
        return jsonResponse({ ok: true, state: updateSnapshot() })
      }
      if (body.type === 'update/check') {
        return jsonResponse({ ok: true, state: await runUpdateCheck() })
      }
      if (body.type === 'update/install') {
        return jsonResponse({ ok: true, state: await installUpdate() })
      }
      return jsonResponse({ ok: false })
    },
  }), 'notify: native control')

  // Публичный приём уведомлений: любой плагин того же профиля присылает сюда
  // короткое сообщение, а плашку рисует клиентская половина dsh-notify.
  ctx.effect(() => ctx.connection.fetch.register({
    path: PUSH_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async request => {
      const declared = Number(request.headers?.get?.('content-length') ?? 0)
      if (Number.isFinite(declared) && declared > PUSH_MAX_BYTES) {
        return jsonResponse({
          ok: false,
          accepted: false,
          deduped: false,
          throttled: false,
          error: `тело больше ${PUSH_MAX_BYTES} байт`,
        }, 413)
      }
      let body
      try {
        body = await request.json()
      } catch {
        body = null
      }
      const result = offerPush(body)
      return jsonResponse(result, result.ok === true ? 200 : 400)
    },
  }), 'notify: public push route')

  // GitHub is asked shortly after startup and then every few hours; a discovered
  // release is offered to every open page through the feed.
  ctx.effect(() => {
    let stopped = false
    const startup = setTimeout(() => {
      if (!stopped) void runUpdateCheck()
    }, UPDATE_CHECK_DELAY_MS)
    const periodic = setInterval(() => {
      if (!stopped) void runUpdateCheck()
    }, UPDATE_RECHECK_MS)
    if (typeof periodic.unref === 'function') periodic.unref()
    return () => {
      stopped = true
      clearTimeout(startup)
      clearInterval(periodic)
    }
  }, 'notify: update checks')

  // A page that was already open when an interaction started, or a notice the
  // live detection missed, still reaches the user: the sweep republishes every
  // interaction that is still waiting, once.
  ctx.effect(() => {
    let stopped = false
    let timer
    const tick = () => {
      if (stopped) return
      void refreshPending()
      timer = setTimeout(tick, 60_000)
    }
    timer = setTimeout(tick, 700)
    return () => {
      stopped = true
      if (timer !== undefined) clearTimeout(timer)
    }
  }, 'notify: pending sweep')
}
