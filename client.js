/**
 * Browser half of the task-notification bundle.
 *
 * Three toast kinds in the Harness look — green "done", amber "your move",
 * red "failed" — drawn in the frame-wide overlay layer, each with its own
 * synthesized sound. Notifications and sound switch independently, and the
 * settings page owns every choice: variant, corner, dwell time, volume,
 * background-only mode and system notifications.
 *
 * The Host half publishes small records; this half long-polls its authenticated
 * route so an idle page holds one quiet request instead of a timer loop. The same
 * feed carries gray "push" plates from other plugins — signatures like an
 * available update or a restart request, one plate per source with a Reload action.
 */

window.__ModuleLoader__.load({
  id: 'dsh-notify',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Locale namespace and the package identity used by the module loader. */
    const NS = 'dsh-notify'
    /** Host route registered by this package's Node half. */
    const FEED_PATH = '/api/dsh-notify/feed'
    /** Host route for native-card presentation and control. */
    const CONTROL_PATH = '/api/dsh-notify/control'
        const SETTINGS_PATH = '/api/dsh-notify/settings'
    const STORAGE_KEY = 'dsh-notify:settings:v1'
    const HISTORY_KEY = 'dsh-notify:history:v1'
    const HISTORY_LIMIT = 10
    const MAX_VISIBLE = 4
    /** Тона полосы слева у серых плашек единого канала уведомлений. */
    const PUSH_TONES = ['info', 'success', 'warn', 'error']
    /** Сколько чужих уведомлений держим одновременно; на один source — одно. */
    const MAX_PLATES = 3

    // Собственная панель плагина в левой панели: ключ main-панели и id строки
    // обязаны совпадать, иначе клик не найдёт страницу. id в состоянии
    // видимости dsh-polish — короткий ('notify'), без префикса 'plugin-'.
    const PANEL_ID = 'plugin-notify'
    const PANEL_SHORT_ID = 'notify'
    const PANEL_ORDER = 23
    const PANEL_VISIBILITY_KEY = 'dsh-polish:panel-visibility'
    const PANELS_CHANGED_EVENT = 'dsh-polish:panels-changed'
    /** Состояние свёрнутых разделов страницы настроек. */
    const MORE_OPEN_KEY = 'dsh-notify:more-open'
    const DANGER_OPEN_KEY = 'dsh-notify:danger-open'
    const CHIP_COLLAPSED_KEY = 'dsh-notify:subagent-chip-collapsed:v1'
    /** Сколько секунд ждём подтверждения очистки истории, затем снимаем «взвод». */
    const CLEAR_ARMED_MS = 5000

    const VARIANTS = ['compact', 'card', 'banner']
    const POSITIONS = ['bottom-right', 'bottom-left', 'top-right', 'top-left']
    /** Где стоит постоянный чип субагентов: в доке композера или в углу экрана. */
    const CHIP_PLACEMENTS = ['dock', 'corner']
    const DURATIONS = [4000, 6000, 10000, 0]
    const THEMES = ['system', 'dark', 'light']
    /** Base text size of a toast in px; every inner size is an em multiple of it. */
    const TEXT_SIZES = [12, 13, 15, 17]
    const FONT_FAMILIES = ['system', 'sans', 'serif', 'mono']
    const FONT_STYLES = ['normal', 'bold', 'italic']
    /** Families the dropdown offers; `system` keeps whatever the app already uses. */
    /** The Windows companion needs one concrete family, not a CSS stack. */
    const NATIVE_FONTS = { system: 'Segoe UI', sans: 'Segoe UI', serif: 'Georgia', mono: 'Consolas' }
    const FONT_STACKS = {
      system: 'inherit',
      sans: '"Segoe UI Variable Text","Segoe UI",Inter,system-ui,-apple-system,"Helvetica Neue",Arial,sans-serif',
      serif: 'Georgia,"Times New Roman","PT Serif",serif',
      mono: '"Cascadia Mono","JetBrains Mono",Consolas,"SF Mono",ui-monospace,monospace',
    }

    /** The platform the page runs on; macOS gets a slightly softer card geometry. */
    const OS = (() => {
      try {
        const brand = navigator.userAgentData !== undefined ? navigator.userAgentData.platform : navigator.platform
        const text = String(brand ?? '')
        if (/mac/i.test(text)) return 'mac'
        if (/win/i.test(text)) return 'windows'
        return 'other'
      } catch {
        return 'other'
      }
    })()

    /** Fixed palettes for an explicitly chosen theme; `system` reads the app tokens. */
    const NATIVE_PALETTES = {
      dark: {
        background: '#FF1C1D22',
        foreground: '#F2F4F7',
        muted: '#A4AAB3',
        border: '#2E3037',
        done: '#3BD69A',
        attention: '#F0BE58',
        error: '#F07B7B',
      },
      light: {
        background: '#FFF7F8FA',
        foreground: '#16181D',
        muted: '#626873',
        border: '#E4E6EB',
        done: '#1FA974',
        attention: '#C08A18',
        error: '#D14B4B',
      },
    }

    const DEFAULTS = {
      notifications: true,
      sound: true,
      gameMode: false,
      subagentInChat: false,
      subagentChip: true,
      subagentChipPlacement: 'dock',
      theme: 'system',
      variant: 'card',
      position: 'bottom-right',
      duration: 6000,
      volume: 90,
      gameMode: false,
      system: false,
      textSize: 13,
      fontFamily: 'system',
      fontStyle: 'normal',
    }

    /** Every visible string, Russian and English; an unknown locale falls back to English. */
    const DICT = {
      ru: {
        doneTitle: 'Задача завершена',
        attentionTitle: 'Нужно ваше действие',
        errorTitle: 'Произошла ошибка',
        doneBody: 'Агент закончил работу.',
        doneIn: 'за {duration}',
        approvalBody: 'Подтвердите вызов инструмента «{tool}».',
        approvalBodyPlain: 'Агент ждёт подтверждения действия.',
        questionBody: 'Агент ждёт вашего ответа.',
        planBody: 'Агент просит проверить план.',
        blockedBody: 'Ход остановлен: нужно ваше разрешение.',
        errorBody: 'Не удалось завершить задачу.',
        maxTokensBody: 'Ответ оборван по лимиту длины.',
        untitledSession: 'Без названия',
        open: 'Перейти',
        dismiss: 'Закрыть',
        reloadPage: 'Перезагрузить',
        muteAction: 'Без звука 15 мин',
        unmuteAction: 'Включить звук',
        subagentBadge: 'субагент',
        kindShortDone: 'готово',
        kindShortAttention: 'внимание',
        kindShortError: 'ошибка',
        subagentFrom: 'из сессии',
        subagentFallback: 'без имени',
        muteMinutes: '15 мин',
        elapsedPrefix: 'висит',
        unitSec: 'с',
        unitMin: 'мин',
        unitHour: 'ч',
        sectionTitle: 'Уведомления',
        pageSubtitle: 'Плашки, звук и оформление в одном разделе',
        pageChipOn: 'Плашки включены',
        pageChipOff: 'Плашки выключены',
        pageRefresh: 'Обновить',
        pageRefreshHint: 'Перечитать настройки, историю и статус обновлений',
        saveHint: 'Сохранить изменения этой группы настроек',
        revertHint: 'Вернуть сохранённые значения этой группы',
        exampleToggleHint: 'Показать или скрыть предпросмотр плашки',
        permissionHint: 'Запросить разрешение на системные уведомления',
        updateCheckHint: 'Проверить доступные обновления плагина',
        updateInstallHint: 'Установить доступное обновление',
        nativeShowHint: 'Показать пример нативной карточки поверх окон',
        historyOpenHint: 'Открыть сессию, к которой относится уведомление',
        clearHint: 'Очистить историю уведомлений (нужно подтверждение)',
        settingsLead: 'Плашка появляется, только если вы не в той сессии, где что-то произошло, или окно приложения не в фокусе. Звук звучит всегда — даже когда вы в этой сессии.',
      settingsLeadShort: 'Плашка — только когда вы не в этой сессии или окно не в фокусе.',
        groupLook: 'Оформление',
        themeLabel: 'Тема плашек',
        themeHint: '«Как в системе» следует светлой или тёмной теме приложения и вашей ОС; можно зафиксировать явно.',
        themeSystem: 'Как в системе',
        themeDark: 'Тёмная',
        themeLight: 'Светлая',
        lookPreview: 'Предпросмотр выбранного стиля',
        textSize: 'Размер текста',
        textSizeHint: 'Базовый размер шрифта плашки; остальные надписи масштабируются вместе с ним.',
        textSizeSmall: 'Мелкий',
        textSizeNormal: 'Обычный',
        textSizeLarge: 'Крупный',
        textSizeHuge: 'Очень крупный',
        fontFamily: 'Шрифт',
        fontFamilyHint: 'Гарнитура текста уведомления.',
        fontSystem: 'Как в приложении',
        fontSans: 'Без засечек',
        fontSerif: 'С засечками',
        fontMono: 'Моноширинный',
        fontStyle: 'Стиль текста',
        fontStyleHint: 'Начертание текста уведомления.',
        styleNormal: 'Обычный',
        styleBold: 'Полужирный',
        styleItalic: 'Курсив',
        groupShow: 'Показ уведомлений',
        notifications: 'Показывать уведомления',
        notificationsHint: 'Плашки в углу окна. Звук настраивается отдельно.',
        subagentInChat: 'Тосты о субагентах в открытом чате',
        subagentInChatHint: 'По умолчанию завершения субагентов не перекрывают чат, в котором вы работаете; включите, чтобы видеть синие плашки и здесь.',
        subagentChipLabel: 'Постоянный чип субагентов',
        subagentChipHint: 'Показывать «субагенты: N работают, M завершено», пока есть что считать. Клик по тексту открывает карточку с именами, статусами, временем и моделью; шеврон сворачивает до счётчика.',
        subagentChip: 'субагенты: {active} {working}, {completed} {done}',
        subagentChipCompact: 'субагенты: {active} · {completed}',
        subagentChipPlacementLabel: 'Где показывать индикатор субагентов',
        subagentChipPlacementHint: 'Под полем ввода — в общей строке статистики, ничего не перекрывает. В углу экрана — поверх содержимого; плашку можно свернуть до счётчика.',
        subagentChipPlacementDock: 'Под полем ввода',
        subagentChipPlacementCorner: 'В углу экрана',
        subagentChipCollapse: 'Свернуть',
        subagentChipExpand: 'Развернуть',
        subagentWorkingOne: 'работает',
        subagentWorkingMany: 'работают',
        subagentDone: 'завершено',
        subagentOpenDetails: 'Подробности о субагентах',
        subagentPanelTitle: 'Субагенты',
        subagentClose: 'Закрыть',
        subagentStateRunning: 'работает',
        subagentStateWaiting: 'ждёт подтверждения',
        subagentStateDone: 'готово',
        subagentStateFailed: 'ошибка',
        subagentDoneFold: '{count} готово',
        subagentDoneEmpty: 'Подробности появятся после следующего запуска',
        subagentNoName: 'Субагент',
        subagentNested: 'вложенный',
        subagentReasonError: 'ошибка',
        subagentReasonMaxTokens: 'лимит токенов',
        subagentReasonAborted: 'отменён',
        subagentReasonBlocked: 'заблокирован',
        subagentReasonInterrupted: 'прерван',
        subagentPanelCollapse: 'Свернуть до счётчика',
        subagentPanelExpand: 'Показать полный текст',
        subagentUnitSecond: 'с',
        subagentUnitMinute: 'м',
        subagentUnitHour: 'ч',
        variant: 'Форма плашки',
        variantHint: 'Компактная строка, карточка с подробностями или широкая полоса.',
        variantCompact: 'Строка',
        variantCard: 'Карточка',
        variantBanner: 'Полоса',
        position: 'Угол экрана',
        positionHint: 'Где появляется стопка плашек.',
        positionBottomRight: 'Справа снизу',
        positionBottomLeft: 'Слева снизу',
        positionTopRight: 'Справа сверху',
        positionTopLeft: 'Слева сверху',
        duration: 'Сколько висит',
        durationHint: 'Через это время плашка уезжает сама.',
        duration4: '4 с',
        duration6: '6 с',
        duration10: '10 с',
        durationNever: 'Не скрывать',
        gameMode: 'Игровой режим',
        gameModeHint: 'Плашки и системные уведомления не показываются, чтобы не перекрывать игру. Звук остаётся.',
        groupSound: 'Звук',
        sound: 'Звуковые уведомления',
        soundHint: 'Мягкие сигналы: завершение, внимание, ошибка.',
        volume: 'Громкость',
        volumeHint: 'Громкость сигналов: 100% — обычно, до 200% — заметно громче.',
        groupSystem: 'Системные уведомления',
        system: 'Показывать в системе',
        systemHint: 'Уведомление Windows, когда приложение свёрнуто или не в фокусе. В полноэкранной игре Windows может его скрыть.',
        systemUnsupported: 'Это окно не поддерживает системные уведомления.',
        systemGranted: 'Разрешение выдано.',
        systemDenied: 'Системные уведомления запрещены в настройках браузера.',
        systemAsk: 'Разрешить',
        groupPreview: 'Проверка',
        previewHint: 'Показать плашку и проиграть звук прямо сейчас.',
        previewDone: 'Завершение',
        previewAttention: 'Внимание',
        previewError: 'Ошибка',
        nativeTest: 'Поверх всех окон',
        nativeTestHint: 'Нативная карточка поверх других приложений — её видно, даже когда Harness не в фокусе.',
        nativeShow: 'Показать',
        nativeUnavailable: 'Нативная карточка доступна в приложении Harness на Windows.',
        groupHistory: 'Недавние',
        historyEmpty: 'Пока пусто. Здесь появятся последние уведомления.',
        clear: 'Очистить',
        previewSession: 'Пример задачи',
        previewErrorText: 'Не удалось выполнить запрос к модели.',
        updateNow: 'Обновить',
        updateGroup: 'Обновления',
        updateCurrent: 'Установленная версия',
        updateStatus: 'Проверка обновлений',
        updateCheck: 'Проверить обновления',
        updateInstall: 'Установить обновление',
        updateChecking: 'Проверяю GitHub…',
        updateInstalling: 'Скачиваю и устанавливаю…',
        updateUpToDate: 'Обновлений нет.',
        updateAvailable: 'Доступна версия {version}.',
        updateInstalled: 'Версия {version} установлена.',
        updateFailed: 'Не удалось проверить обновления: {reason}.',
        updateInstallFailed: 'Не удалось установить обновление: {reason}.',
        updateNever: 'Проверка ещё не выполнялась.',
        updateCheckedAt: 'Проверено в {time}.',
        updateHint: 'Плагин сам проверяет GitHub при запуске и раз в несколько часов.',
        updateRestart: 'Новая версия заработает после перезапуска DeepSeek Harness.',
        updateNoSource: 'Источник обновлений не настроен.',
        updateControlFailed: 'Harness не ответил.',
        groupBehavior: 'Поведение',
        groupEvents: 'События',
        groupBehaviorHint: 'Где и сколько живёт плашка, звук и игровой режим.',
        groupEventsHint: 'Что именно показывать: плашки, субагенты, системные уведомления.',
        saveSettings: 'Сохранить',
        unsaved: 'есть изменения',
        noChanges: 'изменений нет',
        revert: 'Отменить',
        showExample: 'Показать пример',
        hideExample: 'Скрыть пример',
        volumeOffHint: 'Звук выключен — громкость появится после его включения.',
        systemOffHint: 'Системные уведомления выключены — разрешение понадобится после включения.',
        moreTitle: 'Дополнительно',
        moreHint: 'Обновления плагина, нативная карточка поверх окон и журнал последних уведомлений.',
        dangerTitle: 'Опасная зона',
        dangerHint: 'Очистка истории необратима: список «Недавние» станет пустым. Сами настройки плагина не меняются.',
        clearConfirm: 'Нажмите ещё раз, чтобы очистить',
        historyCleared: 'История очищена.',
      },
      en: {
        doneTitle: 'Task finished',
        attentionTitle: 'Your action is needed',
        errorTitle: 'Something went wrong',
        doneBody: 'The agent finished working.',
        doneIn: 'in {duration}',
        approvalBody: 'Confirm the “{tool}” tool call.',
        approvalBodyPlain: 'The agent is waiting for a confirmation.',
        questionBody: 'The agent is waiting for your answer.',
        planBody: 'The agent asks you to review the plan.',
        blockedBody: 'The turn stopped and needs your permission.',
        errorBody: 'The task could not be finished.',
        maxTokensBody: 'The answer was cut off at the length limit.',
        untitledSession: 'Untitled',
        open: 'Open',
        dismiss: 'Dismiss',
        reloadPage: 'Reload',
        muteAction: 'Mute 15 min',
        unmuteAction: 'Unmute',
        subagentBadge: 'subagent',
        kindShortDone: 'done',
        kindShortAttention: 'attention',
        kindShortError: 'error',
        subagentFrom: 'from session',
        subagentFallback: 'unnamed',
        muteMinutes: '15 min',
        elapsedPrefix: 'on screen',
        unitSec: 's',
        unitMin: 'm',
        unitHour: 'h',
        sectionTitle: 'Notifications',
        pageSubtitle: 'Toasts, sound and appearance in one place',
        pageChipOn: 'Toasts on',
        pageChipOff: 'Toasts off',
        pageRefresh: 'Refresh',
        pageRefreshHint: 'Re-read the settings, history and update status',
        saveHint: 'Save the changes of this settings group',
        revertHint: 'Restore the saved values of this group',
        exampleToggleHint: 'Show or hide the toast preview',
        permissionHint: 'Ask for the system notification permission',
        updateCheckHint: 'Check for a new plugin version',
        updateInstallHint: 'Install the available update',
        nativeShowHint: 'Show a sample native card above the windows',
        historyOpenHint: 'Open the session this notification belongs to',
        clearHint: 'Clear the notification history (asks for confirmation)',
        settingsLead: 'A toast appears only when you are not in the chat where it happened, or the app window is not focused. Sound always plays — even while you are in that chat.',
      settingsLeadShort: 'A toast — only when you are not in that chat or the window is not focused.',
        groupLook: 'Appearance',
        themeLabel: 'Toast theme',
        themeHint: '“System” follows the light or dark theme of the app and your OS; you can pin one explicitly.',
        themeSystem: 'System',
        themeDark: 'Dark',
        themeLight: 'Light',
        lookPreview: 'Preview of the selected style',
        textSize: 'Text size',
        textSizeHint: 'Base font size of a toast; every other label scales with it.',
        textSizeSmall: 'Small',
        textSizeNormal: 'Normal',
        textSizeLarge: 'Large',
        textSizeHuge: 'Extra large',
        fontFamily: 'Font',
        fontFamilyHint: 'Typeface of the notification text.',
        fontSystem: 'As in the app',
        fontSans: 'Sans serif',
        fontSerif: 'Serif',
        fontMono: 'Monospace',
        fontStyle: 'Text style',
        fontStyleHint: 'Weight and slant of the notification text.',
        styleNormal: 'Regular',
        styleBold: 'Semibold',
        styleItalic: 'Italic',
        groupShow: 'Notifications',
        notifications: 'Show notifications',
        notificationsHint: 'Toasts in a window corner. Sound is configured separately.',
        subagentInChat: 'Subagent toasts in the open chat',
        subagentInChatHint: 'By default subagent completions do not cover the chat you are working in; turn this on to see the blue toasts there too.',
        subagentChipLabel: 'Persistent subagent chip',
        subagentChipHint: 'Show “subagents: N working, M finished” while there is something to count. Click the text for a card with names, states, elapsed time and model; the chevron collapses it to the counter.',
        subagentChip: 'subagents: {active} {working}, {completed} {done}',
        subagentChipCompact: 'subagents: {active} · {completed}',
        subagentChipPlacementLabel: 'Where to show the subagent indicator',
        subagentChipPlacementHint: 'Under the input — in the shared statistics line, covering nothing. In the screen corner — over content; the chip can be collapsed to the counter.',
        subagentChipPlacementDock: 'Under the input',
        subagentChipPlacementCorner: 'Screen corner',
        subagentChipCollapse: 'Collapse',
        subagentChipExpand: 'Expand',
        subagentWorkingOne: 'is working',
        subagentWorkingMany: 'are working',
        subagentDone: 'finished',
        subagentOpenDetails: 'Subagent details',
        subagentPanelTitle: 'Subagents',
        subagentClose: 'Close',
        subagentStateRunning: 'working',
        subagentStateWaiting: 'waiting for approval',
        subagentStateDone: 'done',
        subagentStateFailed: 'failed',
        subagentDoneFold: '{count} done',
        subagentDoneEmpty: 'Details will appear after the next run',
        subagentNoName: 'Subagent',
        subagentNested: 'nested',
        subagentReasonError: 'error',
        subagentReasonMaxTokens: 'token limit',
        subagentReasonAborted: 'cancelled',
        subagentReasonBlocked: 'blocked',
        subagentReasonInterrupted: 'interrupted',
        subagentPanelCollapse: 'Collapse to counter',
        subagentPanelExpand: 'Show full label',
        subagentUnitSecond: 's',
        subagentUnitMinute: 'm',
        subagentUnitHour: 'h',
        variant: 'Toast shape',
        variantHint: 'A compact line, a card with detail, or a wide strip.',
        variantCompact: 'Line',
        variantCard: 'Card',
        variantBanner: 'Strip',
        position: 'Window corner',
        positionHint: 'Where the toast stack appears.',
        positionBottomRight: 'Bottom right',
        positionBottomLeft: 'Bottom left',
        positionTopRight: 'Top right',
        positionTopLeft: 'Top left',
        duration: 'Dwell time',
        durationHint: 'The toast leaves by itself after this time.',
        duration4: '4 s',
        duration6: '6 s',
        duration10: '10 s',
        durationNever: 'Keep',
        gameMode: 'Game mode',
        gameModeHint: 'No toasts and no system notifications, so nothing covers a game. Sound stays on.',
        groupSound: 'Sound',
        sound: 'Sound notifications',
        soundHint: 'Soft cues: finished, attention, error.',
        volume: 'Volume',
        volumeHint: 'Loudness of the cues: 100% is the usual level, up to 200% for louder.',
        groupSystem: 'System notifications',
        system: 'Show in the system',
        systemHint: 'A Windows notification while the app window is in the background. Windows may hide it in a fullscreen game.',
        systemUnsupported: 'This window does not support system notifications.',
        systemGranted: 'Permission granted.',
        systemDenied: 'System notifications are blocked in the browser settings.',
        systemAsk: 'Allow',
        groupPreview: 'Preview',
        previewHint: 'Show a toast and play its sound right now.',
        previewDone: 'Finished',
        previewAttention: 'Attention',
        previewError: 'Error',
        nativeTest: 'Above all windows',
        nativeTestHint: 'A native card above other applications — visible even when Harness is not focused.',
        nativeShow: 'Show',
        nativeUnavailable: 'The native card is available in the Windows Harness app.',
        groupHistory: 'Recent',
        historyEmpty: 'Nothing yet. The latest notifications appear here.',
        clear: 'Clear',
        previewSession: 'Example task',
        previewErrorText: 'The model request failed.',
        updateNow: 'Update',
        updateGroup: 'Updates',
        updateCurrent: 'Installed version',
        updateStatus: 'Update check',
        updateCheck: 'Check for updates',
        updateInstall: 'Install update',
        updateChecking: 'Checking GitHub…',
        updateInstalling: 'Downloading and installing…',
        updateUpToDate: 'You are up to date.',
        updateAvailable: 'Version {version} is available.',
        updateInstalled: 'Version {version} is installed.',
        updateFailed: 'Could not check for updates: {reason}.',
        updateInstallFailed: 'Could not install the update: {reason}.',
        updateNever: 'Not checked yet.',
        updateCheckedAt: 'Checked at {time}.',
        updateHint: 'The plugin checks GitHub on startup and every few hours.',
        updateRestart: 'The new version starts working after DeepSeek Harness restarts.',
        updateNoSource: 'No update source is configured.',
        updateControlFailed: 'Harness did not answer.',
        groupBehavior: 'Behavior',
        groupEvents: 'Events',
        groupBehaviorHint: 'Where and how long a toast lives, sound and game mode.',
        groupEventsHint: 'What to show: toasts, subagents, system notifications.',
        saveSettings: 'Save',
        unsaved: 'unsaved changes',
        noChanges: 'no changes',
        revert: 'Revert',
        showExample: 'Show example',
        hideExample: 'Hide example',
        volumeOffHint: 'Sound is off — volume appears once it is enabled.',
        systemOffHint: 'System notifications are off — permission is needed after enabling.',
        moreTitle: 'More',
        moreHint: 'Plugin updates, the native card above windows and the recent notifications log.',
        dangerTitle: 'Danger zone',
        dangerHint: 'Clearing the history is irreversible: the Recent list becomes empty. The plugin settings stay as they are.',
        clearConfirm: 'Click again to clear',
        historyCleared: 'History cleared.',
      },
    }

    /**
     * The stylesheet follows the host: surfaces and text come from theme tokens,
     * accent colors from the semantic state tokens, geometry is plain CSS.
     */
    const CSS = `
.dsh-ntf-layer{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;gap:10px;box-sizing:border-box;padding:22px;pointer-events:none;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;--dsh-ntf-shift:10px}
.dsh-ntf-pos-bottom-right{align-items:flex-end;justify-content:flex-end}
.dsh-ntf-pos-bottom-left{align-items:flex-start;justify-content:flex-end}
.dsh-ntf-pos-top-right{align-items:flex-end;justify-content:flex-start}
.dsh-ntf-pos-top-left{align-items:flex-start;justify-content:flex-start}
.dsh-ntf-pos-top-right,.dsh-ntf-pos-top-left{--dsh-ntf-shift:-10px}
.dsh-ntf-kind-done{--dsh-ntf-accent:var(--dsw-alias-state-success-primary)}
.dsh-ntf-kind-attention{--dsh-ntf-accent:var(--dsw-alias-state-warn-primary)}
.dsh-ntf-kind-error{--dsh-ntf-accent:var(--dsw-alias-state-error-primary)}
/* Единый канал уведомлений: серая плашка surface-2, рамка border-l2,
   полоса тона 3px слева, radius 10; кнопка «Перезагрузить» — по гайду. */
.dsh-ntf-plate{--dsh-ntf-tone:var(--dsw-alias-brand-primary);position:relative;box-sizing:border-box;display:flex;gap:10px;width:min(400px,100%);max-width:100%;padding:12px 12px 12px 15px;pointer-events:auto;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;box-shadow:0 16px 34px -24px color-mix(in srgb, var(--dsw-alias-label-primary) 45%, transparent);animation:dsh-ntf-enter .18s ease-out both}
.dsh-ntf-plate::before{content:'';position:absolute;top:0;bottom:0;left:0;width:3px;border-radius:10px 0 0 10px;background:var(--dsh-ntf-tone)}
.dsh-ntf-plate-info{--dsh-ntf-tone:var(--dsw-alias-brand-primary)}
.dsh-ntf-plate-success{--dsh-ntf-tone:var(--dsw-alias-state-success-primary)}
.dsh-ntf-plate-warn{--dsh-ntf-tone:var(--dsw-alias-state-warn-primary)}
.dsh-ntf-plate-error{--dsh-ntf-tone:var(--dsw-alias-state-error-primary)}
.dsh-ntf-plate-body{display:flex;flex:1;flex-direction:column;gap:4px;min-width:0}
.dsh-ntf-plate-title{font-size:13px;font-weight:600;line-height:20px;overflow-wrap:normal;word-break:normal;hyphens:auto}
.dsh-ntf-plate-text{margin:0;color:var(--dsw-alias-label-secondary);font-size:12.5px;line-height:18px;text-align:justify;hyphens:auto;overflow-wrap:anywhere}
.dsh-ntf-plate-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
.dsh-ntf-plate-btn{appearance:none;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:32px;padding:0 12px;border:1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, transparent);border-radius:10px;background:color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent);color:var(--dsw-alias-brand-primary);font:inherit;font-size:12.5px;font-weight:600;line-height:1;white-space:nowrap;cursor:pointer;transition:background .12s ease,border-color .12s ease}
.dsh-ntf-plate-btn:hover{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, transparent)}
.dsh-ntf-plate-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-ntf-plate-close{appearance:none;display:inline-flex;flex:none;align-self:flex-start;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:15px;line-height:1;cursor:pointer;transition:background .12s ease,color .12s ease}
.dsh-ntf-plate-close:hover{background:color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent);color:var(--dsw-alias-label-primary)}
.dsh-ntf-plate-close:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-ntf-card.is-subagent{--dsh-ntf-accent:#5AA7FF}
.dsh-ntf-kind-chip{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;height:32px;margin-left:8px;padding:0 12px;border:1px solid color-mix(in srgb, currentColor 45%, transparent);border-radius:10px;font-size:0.78em;font-weight:600;letter-spacing:0.02em;text-transform:uppercase;vertical-align:middle;white-space:nowrap}
.dsh-ntf-kind-chip.kind-done{color:#3BD69A;background:rgba(59,214,154,0.16)}
.dsh-ntf-kind-chip.kind-attention{color:#F0BE58;background:rgba(240,190,88,0.16)}
.dsh-ntf-kind-chip.kind-error{color:#F07B7B;background:rgba(240,123,123,0.16)}
.dsh-ntf-card.is-subagent.dsh-ntf-kind-done .dsh-ntf-icon{color:#3BD69A}
.dsh-ntf-card.is-subagent.dsh-ntf-kind-attention .dsh-ntf-icon{color:#F0BE58}
.dsh-ntf-card.is-subagent.dsh-ntf-kind-error .dsh-ntf-icon{color:#F07B7B}
.dsh-ntf-card.dsh-ntf-gradient{background:linear-gradient(135deg,color-mix(in srgb, var(--dsh-ntf-accent) 22%, var(--dsh-ntf-surface, #1C1D22)) 0%, var(--dsh-ntf-surface, #1C1D22) 62%);box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--dsh-ntf-accent) 26%, transparent),0 20px 44px -22px color-mix(in srgb, var(--dsh-ntf-text) 45%, transparent)}
.dsh-ntf-card{--dsh-ntf-surface:var(--dsw-alias-bg-overlay);--dsh-ntf-text:var(--dsw-alias-label-primary);--dsh-ntf-muted:var(--dsw-alias-label-secondary);--dsh-ntf-edge:var(--dsw-alias-border-l2);--dsh-ntf-chip:color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);--dsh-ntf-chip-hover:color-mix(in srgb, var(--dsw-alias-label-primary) 15%, transparent);position:relative;box-sizing:border-box;width:min(392px,calc(100vw - 32px));overflow:hidden;pointer-events:auto;border:1px solid var(--dsh-ntf-edge);border-radius:13px;background:var(--dsh-ntf-surface);color:var(--dsh-ntf-text);font-family:var(--dsh-ntf-font-family,inherit);font-size:var(--dsh-ntf-font-size,13px);font-style:var(--dsh-ntf-font-style,normal);font-weight:var(--dsh-ntf-font-weight,400);box-shadow:inset 3px 0 0 var(--dsh-ntf-accent),0 20px 44px -22px color-mix(in srgb, var(--dsh-ntf-text) 45%, transparent);animation:dsh-ntf-enter .18s ease-out both}
.dsh-ntf-card[data-theme="dark"]{--dsh-ntf-surface:#1C1D22;--dsh-ntf-text:#F2F4F7;--dsh-ntf-muted:#A4AAB3;--dsh-ntf-edge:#2E3037;--dsh-ntf-chip:#2A2C33;--dsh-ntf-chip-hover:#34363E}
.dsh-ntf-card[data-theme="light"]{--dsh-ntf-surface:#FFFFFF;--dsh-ntf-text:#16181D;--dsh-ntf-muted:#626873;--dsh-ntf-edge:#E4E6EB;--dsh-ntf-chip:#F1F2F5;--dsh-ntf-chip-hover:#E8EAEF}
.dsh-ntf-card[data-theme="dark"].dsh-ntf-kind-done{--dsh-ntf-accent:#3BD69A}
.dsh-ntf-card[data-theme="dark"].dsh-ntf-kind-attention{--dsh-ntf-accent:#F0BE58}
.dsh-ntf-card[data-theme="dark"].dsh-ntf-kind-error{--dsh-ntf-accent:#F07B7B}
.dsh-ntf-card[data-theme="light"].dsh-ntf-kind-done{--dsh-ntf-accent:#1FA974}
.dsh-ntf-card[data-theme="light"].dsh-ntf-kind-attention{--dsh-ntf-accent:#C08A18}
.dsh-ntf-card[data-theme="light"].dsh-ntf-kind-error{--dsh-ntf-accent:#D14B4B}
.dsh-ntf-card[data-theme="dark"][data-os="mac"]{border-radius:16px}
.dsh-ntf-card[data-theme="light"][data-os="mac"]{border-radius:16px}
.dsh-ntf-card[data-os="mac"]{border-radius:15px;box-shadow:inset 3px 0 0 var(--dsh-ntf-accent),0 24px 54px -26px color-mix(in srgb, var(--dsh-ntf-text) 40%, transparent)}
.dsh-ntf-card[data-variant="banner"]{width:min(462px,calc(100vw - 32px))}
.dsh-ntf-card.is-leaving{animation:dsh-ntf-leave .18s ease-in both}
.dsh-ntf-icon{display:inline-flex;flex:none;align-items:center;justify-content:center;width:34px;height:34px;border-radius:10px;background:color-mix(in srgb, var(--dsh-ntf-accent) 14%, transparent);color:var(--dsh-ntf-accent)}
.dsh-ntf-compact .dsh-ntf-icon{width:28px;height:28px;border-radius:9px}
.dsh-ntf-title{display:flex;align-items:center;gap:6px;font-size:1.04em;font-weight:var(--dsh-ntf-title-weight,600);line-height:1.45em;color:var(--dsh-ntf-text)}
.dsh-ntf-count{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;height:32px;padding:0 12px;border:1px solid color-mix(in srgb, var(--dsh-ntf-accent) 45%, transparent);border-radius:10px;background:color-mix(in srgb, var(--dsh-ntf-accent) 15%, transparent);color:var(--dsh-ntf-accent);font-size:0.85em;font-weight:600;line-height:1}
.dsh-ntf-meta{overflow:hidden;color:var(--dsh-ntf-muted);font-size:0.88em;line-height:1.4em;white-space:nowrap;text-overflow:ellipsis}
.dsh-ntf-body{margin:8px 0 0;color:var(--dsh-ntf-text);font-size:1em;line-height:1.46em;overflow-wrap:anywhere;text-align:justify;hyphens:auto}
.dsh-ntf-compact{display:flex;align-items:center;gap:10px;padding:11px 11px 11px 14px}
.dsh-ntf-compact-body{display:flex;flex:1;flex-direction:column;gap:1px;min-width:0}
.dsh-ntf-inline{overflow:hidden;color:var(--dsh-ntf-muted);font-size:0.92em;line-height:1.4em;white-space:nowrap;text-overflow:ellipsis}
.dsh-ntf-card--rich{padding:14px 14px 13px 16px}
.dsh-ntf-head{display:flex;align-items:flex-start;gap:11px}
.dsh-ntf-heading{display:flex;flex:1;flex-direction:column;gap:1px;min-width:0}
.dsh-ntf-foot{display:flex;align-items:center;gap:10px;margin-top:11px}
.dsh-ntf-time{margin-left:auto;color:var(--dsh-ntf-muted);font-size:0.85em;font-variant-numeric:tabular-nums}
.dsh-ntf-banner{display:flex;align-items:center;gap:11px;padding:12px 12px 12px 15px}
.dsh-ntf-banner-text{display:flex;flex:1;flex-direction:column;gap:1px;min-width:0}
.dsh-ntf-banner-body{color:var(--dsh-ntf-muted);font-size:0.92em;line-height:1.42em;overflow-wrap:anywhere;text-align:justify;hyphens:auto}
.dsh-ntf-close{display:inline-flex;flex:none;align-items:center;justify-content:center;width:30px;height:30px;padding:0;border:0;border-radius:50%;background:var(--dsh-ntf-chip);color:var(--dsh-ntf-muted);font:inherit;font-size:1.38em;font-weight:500;line-height:1;cursor:pointer;transition:background .12s ease,color .12s ease}
.dsh-ntf-close:hover{background:var(--dsh-ntf-chip-hover);color:var(--dsh-ntf-text)}
.dsh-ntf-head .dsh-ntf-close,.dsh-ntf-compact .dsh-ntf-close{align-self:flex-start}
.dsh-ntf-banner .dsh-ntf-close{align-self:center}
.dsh-ntf-action{appearance:none;height:29px;padding:0 13px;border:1px solid color-mix(in srgb, var(--dsh-ntf-accent) 32%, transparent);border-radius:9px;background:color-mix(in srgb, var(--dsh-ntf-accent) 12%, transparent);color:var(--dsh-ntf-text);font:inherit;font-size:0.92em;font-weight:500;line-height:1.5em;cursor:pointer;transition:background .12s ease}
.dsh-ntf-mute.is-on{background:color-mix(in srgb, var(--dsh-ntf-accent) 22%, transparent);border-color:color-mix(in srgb, var(--dsh-ntf-accent) 60%, transparent)}
.dsh-ntf-action:hover{background:color-mix(in srgb, var(--dsh-ntf-accent) 20%, transparent)}
.dsh-ntf-progress{position:absolute;right:0;bottom:0;left:0;height:2px;opacity:.45;background:var(--dsh-ntf-accent);transform-origin:left;animation-name:dsh-ntf-progress;animation-timing-function:linear;animation-fill-mode:forwards}
.dsh-ntf-close:focus-visible,.dsh-ntf-action:focus-visible,.dsh-ntf-card:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
@keyframes dsh-ntf-enter{from{opacity:0;transform:translateY(var(--dsh-ntf-shift)) scale(.985)}to{opacity:1;transform:none}}
@keyframes dsh-ntf-leave{to{opacity:0;transform:translateY(-4px) scale(.99)}}
@keyframes dsh-ntf-progress{from{transform:scaleX(1)}to{transform:scaleX(0)}}
.dsh-ntf-settings{display:flex;flex-direction:column;box-sizing:border-box;width:100%;max-height:100%;height:100%;min-height:0;overflow:hidden;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px}
/* Встроенная карточка страницы «Плагины»: высоту задаёт страница, скроллит она же. */
.dsh-ntf-settings-embedded{height:auto;max-height:none;overflow:visible}
.dsh-ntf-settings-embedded .dsh-ntf-settings-scroll{flex:0 0 auto;overflow:visible}
.dsh-ntf-settings-scroll{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable}
.dsh-ntf-settings-inner{box-sizing:border-box;max-width:960px;padding:24px 28px 40px;margin:0 auto;display:flex;flex-direction:column;gap:16px}
.dsh-ntf-page-head{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.dsh-ntf-page-icon{flex:0 0 auto;display:flex;align-items:center;justify-content:center;width:52px;height:52px;border-radius:14px;font-size:24px;line-height:1;background:color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent);border:1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 34%, transparent)}
.dsh-ntf-page-text{flex:1 1 220px;min-width:0;display:flex;flex-direction:column;gap:2px}
.dsh-ntf-page-title{margin:0;font-size:20px;font-weight:600;line-height:26px}
.dsh-ntf-page-sub{margin:0;font-size:12.5px;line-height:18px;color:var(--dsw-alias-label-secondary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;text-align:justify;hyphens:auto}
.dsh-ntf-page-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:flex-end;margin-left:auto}
.dsh-ntf-chip{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;border:1px solid color-mix(in srgb, var(--dsw-alias-state-success-primary) 55%, transparent);border-radius:10px;background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 16%, transparent);color:var(--dsw-alias-state-success-primary);font-size:12.5px;font-weight:600;line-height:1;white-space:nowrap;flex:0 0 auto;min-width:0;max-width:100%}
.dsh-ntf-chip.is-off{border-color:var(--dsw-alias-border-l2);background:color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);color:var(--dsw-alias-label-secondary)}
.dsh-ntf-chip-dot{flex:0 0 auto;width:6px;height:6px;border-radius:50%;background:currentColor}
.dsh-ntf-subagents{position:relative;box-sizing:border-box;display:inline-flex;align-items:center;max-width:100%;min-width:0;height:28px;padding:0;border:1px solid color-mix(in srgb, #5AA7FF 55%, transparent);border-radius:10px;background:color-mix(in srgb, #5AA7FF 16%, transparent);color:var(--dsw-alias-label-primary);font-size:12px;font-weight:600;line-height:1;white-space:nowrap;pointer-events:auto;box-shadow:0 8px 20px -10px color-mix(in srgb, var(--dsw-alias-label-primary) 45%, transparent);transition:background .12s ease,border-color .12s ease}
.dsh-ntf-subagents:hover{border-color:color-mix(in srgb, #5AA7FF 75%, transparent);background:color-mix(in srgb, #5AA7FF 24%, transparent)}
.dsh-ntf-subagents-dot{flex:0 0 auto;width:6px;height:6px;border-radius:50%;background:#5AA7FF}
.dsh-ntf-subagents.is-idle .dsh-ntf-subagents-dot{background:var(--dsw-alias-label-secondary)}
.dsh-ntf-subagents-btn{appearance:none;box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;align-self:stretch;min-width:0;margin:0;padding:0 4px 0 12px;border:0;border-radius:10px 0 0 10px;background:transparent;color:inherit;font:inherit;line-height:1;white-space:nowrap;cursor:pointer}
.dsh-ntf-subagents-btn:focus-visible,.dsh-ntf-subagents-fold:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-ntf-subagents-text{min-width:0;overflow:hidden;text-overflow:ellipsis}
.dsh-ntf-subagents-chevron{flex:0 0 auto;font-size:10px;line-height:1;opacity:.55}
.dsh-ntf-subagents-fold{appearance:none;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;align-self:stretch;flex:0 0 auto;width:24px;padding:0;margin:0;border:0;border-left:1px solid color-mix(in srgb, #5AA7FF 28%, transparent);border-radius:0 10px 10px 0;background:transparent;color:inherit;font:inherit;cursor:pointer;transition:background .12s ease}
.dsh-ntf-subagents-fold:hover{background:color-mix(in srgb, #5AA7FF 16%, transparent)}
.dsh-ntf-subagents.is-dock{flex:0 0 auto;height:22px;padding:0;border-color:transparent;border-radius:8px;background:transparent;color:var(--dsw-alias-label-tertiary);font-size:12px;font-weight:500;line-height:20px;box-shadow:none}
.dsh-ntf-subagents.is-dock:hover{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary)}
.dsh-ntf-subagents.is-dock .dsh-ntf-subagents-btn{margin:0;padding:1px 3px 1px 8px;border-radius:8px 0 0 8px;transition:background .12s ease}
.dsh-ntf-subagents.is-dock .dsh-ntf-subagents-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-ntf-subagents.is-dock .dsh-ntf-subagents-fold{width:20px;border-left-color:transparent;border-radius:0 8px 8px 0;transition:background .12s ease}
.dsh-ntf-subagents.is-dock .dsh-ntf-subagents-fold:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-ntf-subagents.is-dock .dsh-ntf-subagents-chevron{font-size:9px}
[data-composer-dock]:has(.dsh-ntf-subagents.is-dock){flex-wrap:wrap;row-gap:2px}
.dsh-ntf-subagents-pop{position:absolute;z-index:2147483601;box-sizing:border-box;display:flex;flex-direction:column;width:min(380px,calc(100vw - 24px));max-height:min(62vh,460px);overflow:hidden;border:1px solid var(--dsw-alias-border-l4);border-radius:14px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);box-shadow:0 22px 52px -18px color-mix(in srgb, var(--dsw-alias-label-primary) 55%, transparent);font-size:12.5px;font-weight:400;line-height:1.35;text-align:left;white-space:normal;pointer-events:auto;cursor:default}
.dsh-ntf-subagents-pop.is-above{bottom:calc(100% + 8px)}
.dsh-ntf-subagents-pop.is-below{top:calc(100% + 8px)}
.dsh-ntf-subagents-pop.is-right{right:0}
.dsh-ntf-subagents-pop.is-left{left:0}
.dsh-ntf-subagents-pop-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 10px 10px 14px;border-bottom:1px solid var(--dsw-alias-border-l2)}
.dsh-ntf-subagents-pop-title{font-size:13px;font-weight:600;line-height:18px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-ntf-subagents-pop-close{appearance:none;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:32px;height:32px;padding:0;margin:0;border:1px solid transparent;border-radius:10px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:14px;line-height:1;cursor:pointer;transition:background .12s ease,color .12s ease}
.dsh-ntf-subagents-pop-close:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-ntf-subagents-pop-close:focus-visible,.dsh-ntf-subagents-done-toggle:focus-visible,.dsh-ntf-subagents-pop-action:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-ntf-subagents-list{list-style:none;display:flex;flex-direction:column;gap:2px;min-height:0;margin:0;padding:6px 8px;overflow-y:auto;overscroll-behavior:contain}
.dsh-ntf-subagent{display:grid;grid-template-columns:14px minmax(0,1fr) auto;column-gap:8px;align-items:baseline;padding:6px 6px;border-radius:8px}
.dsh-ntf-subagent:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-ntf-subagent-mark{font-size:11px;line-height:17px;text-align:center;color:#5AA7FF}
.dsh-ntf-subagent.is-nested .dsh-ntf-subagent-mark{color:var(--dsw-alias-label-secondary)}
.dsh-ntf-subagent.is-done .dsh-ntf-subagent-mark{color:var(--dsw-alias-state-success-primary)}
.dsh-ntf-subagent.is-failed .dsh-ntf-subagent-mark{color:var(--dsw-alias-state-error-primary, #E05B5B)}
.dsh-ntf-subagent.is-waiting .dsh-ntf-subagent-mark{color:#E8B341}
.dsh-ntf-subagent-main{display:flex;flex-direction:column;gap:2px;min-width:0}
.dsh-ntf-subagent-name{font-weight:600;line-height:17px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-ntf-subagent-meta{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 6px;min-width:0;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:15px}
.dsh-ntf-subagent-state{white-space:nowrap}
.dsh-ntf-subagent.is-failed .dsh-ntf-subagent-state{color:var(--dsw-alias-state-error-primary, #E05B5B)}
.dsh-ntf-subagent.is-waiting .dsh-ntf-subagent-state{color:#E8B341}
.dsh-ntf-subagent-reason{min-width:0;overflow-wrap:anywhere;hyphens:auto}
.dsh-ntf-subagent-time{color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:17px;font-variant-numeric:tabular-nums;white-space:nowrap}
.dsh-ntf-subagents-done-toggle{appearance:none;display:flex;align-items:center;gap:8px;width:100%;min-height:32px;margin:2px 0 0;padding:6px 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;font-weight:600;line-height:17px;text-align:left;cursor:pointer;transition:background .12s ease,color .12s ease}
.dsh-ntf-subagents-done-toggle:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-ntf-subagents-done-toggle .dsh-ntf-subagent-mark{line-height:17px}
.dsh-ntf-subagents-done-toggle .dsh-ntf-subagents-chevron{margin-left:auto}
.dsh-ntf-subagents-empty{margin:0;padding:6px 10px 8px;color:var(--dsw-alias-label-tertiary);font-size:11.5px;line-height:16px}
.dsh-ntf-subagents-pop-foot{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:8px 10px;border-top:1px solid var(--dsw-alias-border-l2)}
.dsh-ntf-subagents-pop-action{appearance:none;box-sizing:border-box;height:32px;padding:0 12px;border:1px solid var(--dsw-alias-border-l4);border-radius:10px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;font-weight:600;line-height:1;white-space:nowrap;cursor:pointer;transition:background .12s ease}
.dsh-ntf-subagents-pop-action:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-ntf-refresh{appearance:none;height:32px;padding:0 12px;border-radius:10px;border:1px solid var(--dsw-alias-border-l4);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;font-weight:600;line-height:18px;cursor:pointer}
.dsh-ntf-refresh:hover{background:var(--dsw-alias-bg-layer-2)}
.dsh-ntf-refresh:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-ntf-refresh:disabled{opacity:.55;cursor:default}
.dsh-ntf-lead{margin:0;color:var(--dsw-alias-label-secondary);font-size:12.5px;line-height:18px;text-align:justify;hyphens:auto}
.dsh-ntf-group{display:flex;flex-direction:column;gap:12px;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-alias-bg-layer-1);padding:16px}
.dsh-ntf-group-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.dsh-ntf-group-title{display:flex;align-items:center;gap:8px;margin:0;padding:0;font-size:14px;font-weight:600;line-height:20px}
.dsh-ntf-group-title::before{content:'';flex:0 0 auto;width:3px;height:14px;border-radius:2px;background:var(--dsw-alias-brand-primary)}
.dsh-ntf-group-head .dsh-ntf-group-title{padding:0}
.dsh-ntf-group-body{display:flex;flex-direction:column}
.dsh-ntf-row{display:flex;flex-wrap:wrap;align-items:center;gap:16px;padding:9px 0}
.dsh-ntf-row + .dsh-ntf-row{border-top:1px solid var(--dsw-alias-border-l1)}
.dsh-ntf-row-text{flex:1;min-width:0}
.dsh-ntf-row-title{font-size:13px;line-height:20px}
.dsh-ntf-row-desc{margin-top:2px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:17px;text-align:justify;hyphens:auto}
.dsh-ntf-row-control{display:flex;flex:none;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:10px}
.dsh-ntf-switch{position:relative;box-sizing:border-box;width:38px;height:22px;padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-layer-2);cursor:pointer;transition:background .15s ease,border-color .15s ease}
.dsh-ntf-switch.is-on{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-brand-primary)}
.dsh-ntf-switch:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-ntf-knob{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-bg-overlay);transition:transform .15s ease}
.dsh-ntf-switch.is-on .dsh-ntf-knob{transform:translateX(16px)}
.dsh-ntf-seg{display:inline-flex;gap:2px;padding:2px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-base)}
.dsh-ntf-seg-btn{appearance:none;height:32px;padding:0 12px;border:0;border-radius:10px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;white-space:nowrap;cursor:pointer}
.dsh-ntf-seg-btn:hover{color:var(--dsw-alias-label-primary)}
.dsh-ntf-seg-btn.is-on{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l1)}
.dsh-ntf-seg-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsh-ntf-range{width:132px;accent-color:var(--dsw-alias-brand-primary)}
.dsh-ntf-value{width:40px;color:var(--dsw-alias-label-secondary);font-size:12px;text-align:right;font-variant-numeric:tabular-nums}
.dsh-ntf-previews{display:flex;flex-wrap:wrap;gap:8px;padding:0}
.dsh-ntf-preview{display:inline-flex;align-items:center;gap:8px;height:34px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer}
.dsh-ntf-preview:hover{background:var(--dsw-alias-bg-layer-2)}
.dsh-ntf-preview:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-ntf-preview-dot{width:8px;height:8px;border-radius:50%;background:var(--dsh-ntf-accent)}
.dsh-ntf-look{padding:0}
.dsh-ntf-look-row{display:flex;flex-wrap:wrap;align-items:center;gap:16px;padding:4px 0 12px}
.dsh-ntf-select{box-sizing:border-box;height:32px;min-width:190px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}
.dsh-ntf-select:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsh-ntf-stage{display:flex;align-items:center;justify-content:center;min-height:168px;padding:18px;border:1px dashed var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-base)}
.dsh-ntf-stage[data-pos="bottom-right"]{align-items:flex-end;justify-content:flex-end}
.dsh-ntf-stage[data-pos="bottom-left"]{align-items:flex-start;justify-content:flex-end}
.dsh-ntf-stage[data-pos="top-right"]{align-items:flex-end;justify-content:flex-start}
.dsh-ntf-stage[data-pos="top-left"]{align-items:flex-start;justify-content:flex-start}
.dsh-ntf-stage .dsh-ntf-card{max-width:100%;animation:none;pointer-events:none}
.dsh-ntf-stage .dsh-ntf-progress{animation-iteration-count:infinite}
.dsh-ntf-stage .dsh-ntf-card{animation:none;pointer-events:none}
.dsh-ntf-note{margin:0;padding:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:17px;text-align:justify;hyphens:auto}
.dsh-ntf-history{list-style:none;margin:0;padding:0;max-height:216px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin}
.dsh-ntf-history-row{display:flex;align-items:center;gap:10px;width:100%;padding:7px 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:18px;text-align:left;cursor:pointer}
.dsh-ntf-history-row:disabled{cursor:default}
.dsh-ntf-history-row:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
.dsh-ntf-history-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--dsh-ntf-accent)}
.dsh-ntf-history-text{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.dsh-ntf-history-time{flex:none;color:var(--dsw-alias-label-secondary);font-size:11px;font-variant-numeric:tabular-nums}
.dsh-ntf-empty{margin:0;padding:10px 0;color:var(--dsw-alias-label-secondary);font-size:12px}
.dsh-ntf-link{appearance:none;padding:0;border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer}
.dsh-ntf-link:hover{color:var(--dsw-alias-label-primary)}
/* Аккордеоны второстепенного: «Дополнительно» и «Опасная зона». */
.dsh-ntf-acc{display:flex;flex-direction:column;min-width:0;border:1px solid var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-alias-bg-layer-1)}
.dsh-ntf-acc.is-danger{border-color:color-mix(in srgb, var(--dsw-alias-state-error-primary) 38%, var(--dsw-alias-border-l2));background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 4%, var(--dsw-alias-bg-layer-1))}
.dsh-ntf-acc-toggle{display:flex;flex:1 1 auto;flex-wrap:wrap;align-items:center;gap:8px;min-width:0;box-sizing:border-box;width:100%;padding:14px 16px;border:0;border-radius:14px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;font-weight:600;line-height:20px;text-align:left;cursor:pointer}
.dsh-ntf-acc-toggle:hover{color:var(--dsw-alias-brand-primary)}
.dsh-ntf-acc-toggle:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-ntf-acc.is-danger .dsh-ntf-acc-toggle{color:var(--dsw-alias-state-error-primary)}
.dsh-ntf-acc-chevron{flex:none;width:14px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1}
.dsh-ntf-acc-title{min-width:0;overflow-wrap:anywhere}
.dsh-ntf-acc-badge{flex:none;box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;min-height:22px;padding:1px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11.5px;font-weight:600;line-height:16px;white-space:nowrap}
.dsh-ntf-acc-badge::before{content:'';flex:none;width:6px;height:6px;border-radius:50%;background:currentColor}
.dsh-ntf-acc-body{display:flex;flex-direction:column;gap:10px;min-width:0;padding:0 16px 16px;border-top:.5px solid var(--dsw-alias-border-l1);padding-top:14px}
.dsh-ntf-acc-body[hidden]{display:none}
.dsh-ntf-acc-body .dsh-ntf-group{margin:0}
/* Сохранение рядом с полями: бейдж «есть изменения» и кнопки. */
.dsh-ntf-savebar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 12px;min-width:0;margin-top:12px;padding-top:12px;border-top:.5px solid var(--dsw-alias-border-l1)}
.dsh-ntf-savebar-badge{box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:1px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11.5px;font-weight:600;line-height:18px;white-space:nowrap}
.dsh-ntf-savebar-badge::before{content:'';flex:none;width:6px;height:6px;border-radius:50%;background:currentColor}
.dsh-ntf-savebar-badge.is-dirty{border-color:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 55%, transparent);background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent);color:var(--dsw-alias-state-warn-primary)}
.dsh-ntf-savebar-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-left:auto}
.dsh-ntf-save{appearance:none;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;padding:0 12px;border:1px solid var(--dsw-alias-border-l4);border-radius:10px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;font-weight:600;line-height:1;white-space:nowrap;cursor:pointer}
.dsh-ntf-save:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
.dsh-ntf-save:disabled{opacity:.55;cursor:default}
.dsh-ntf-save:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-ntf-save.is-primary{border-color:color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, transparent);background:color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent);color:var(--dsw-alias-brand-primary)}
.dsh-ntf-save.is-primary:hover:not(:disabled){background:color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, transparent)}
.dsh-ntf-save.is-danger{border-color:color-mix(in srgb, var(--dsw-alias-state-error-primary) 50%, transparent);background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 16%, transparent);color:var(--dsw-alias-state-error-primary)}
.dsh-ntf-save.is-danger:hover:not(:disabled){background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 26%, transparent)}
.dsh-ntf-preview-toggle{appearance:none;display:inline-flex;align-items:center;gap:8px;height:32px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;font-weight:600;cursor:pointer}
.dsh-ntf-preview-toggle:hover{background:var(--dsw-alias-bg-layer-2)}
.dsh-ntf-preview-toggle:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-ntf-preview-body{margin-top:10px}
.dsh-ntf-preview-body[hidden]{display:none}
@media (max-width:760px){.dsh-ntf-settings-inner{padding:18px 16px 32px !important}.dsh-ntf-page-actions{margin-left:0;width:100%;justify-content:flex-start}.dsh-ntf-savebar-actions{width:100%;margin-left:0}.dsh-ntf-savebar-actions .dsh-ntf-save{flex:1 1 auto}.dsh-ntf-acc-toggle{padding:12px}.dsh-ntf-acc-body{padding:0 12px 12px;padding-top:12px}.dsh-ntf-row{gap:10px}.dsh-ntf-row-control{justify-content:flex-start}}
@media (max-width:640px){.dsh-ntf-plate{padding:12px 10px 12px 13px}.dsh-ntf-plate-btn{flex:1 1 auto}}
@media (prefers-reduced-motion: reduce){.dsh-ntf-card{animation:none}.dsh-ntf-progress{animation:none}}
`

    /** Bound by `apply`; every visible string goes through it. */
    let boundTranslate

    function lookup(key) {
      if (boundTranslate !== undefined) {
        try {
          const value = boundTranslate(key)
          if (typeof value === 'string' && value !== '' && value !== key) return value
        } catch {
          // Fall through to the literal dictionaries.
        }
      }
      return DICT.en[key] ?? DICT.ru[key] ?? key
    }

    /** Translate one key, optionally filling `{name}` placeholders. */
    function t(key, params) {
      const text = lookup(key)
      if (params === undefined) return text
      return text.replace(/\{(\w+)\}/gu, (match, name) => (params[name] === undefined ? match : String(params[name])))
    }

    /* --- Видимость панели в левой панели (общий ключ dsh-polish) ---------- */

    /** localStorage панелей; null, если хранилище недоступно (тесты, приватный режим). */
    function panelStorage() {
      try {
        if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
        if (typeof localStorage !== 'undefined' && localStorage) return localStorage
      } catch {
        // доступ к хранилищу запрещён — работаем на состоянии по умолчанию
      }
      return null
    }

    /**
     * Состояние панелей из общего ключа dsh-polish:
     * `{ visible: string[], pinned: string[] }`, id — короткие ('notify').
     * Пока пользователь ничего не менял, ключа нет: состояние по умолчанию —
     * как у dsh-polish, панель видна и закреплена. Битое значение — то же самое.
     */
    function readPanelState() {
      const fallback = { visible: [PANEL_SHORT_ID], pinned: [PANEL_SHORT_ID] }
      const storage = panelStorage()
      if (storage === null) return fallback
      try {
        const raw = storage.getItem(PANEL_VISIBILITY_KEY)
        if (raw === null || raw === '') return fallback
        const parsed = JSON.parse(raw)
        if (parsed === null || typeof parsed !== 'object') return fallback
        const ids = (value) => (Array.isArray(value) ? value.filter((id) => typeof id === 'string') : [])
        return { visible: ids(parsed.visible), pinned: ids(parsed.pinned) }
      } catch {
        return fallback
      }
    }

    /** Закреплена ли панель уведомлений: только закреплённые строки видны в левой панели. */
    function isPanelPinned() {
      return readPanelState().pinned.includes(PANEL_SHORT_ID)
    }

    /** A minimal observable value React can subscribe to. */
    function createStore(initial) {
      let value = initial
      const listeners = new Set()
      return {
        get: () => value,
        set(next) {
          value = next
          for (const listener of [...listeners]) {
            try {
              listener()
            } catch {
              // One broken subscriber must not stop the others.
            }
          }
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
      }
    }

    /** Subscribe one component to a store without external state libraries. */
    function useStore(store) {
      const [value, setValue] = React.useState(store.get())
      React.useEffect(() => store.subscribe(() => setValue(store.get())), [store])
      return value
    }

    /** Clamp a stored choice to the values this version understands. */
    function pick(value, allowed, fallback) {
      return allowed.includes(value) ? value : fallback
    }

    /** The theme a card should draw with; `system` leaves the app tokens in charge. */
    function resolvedTheme(settings) {
      const chosen = pick(settings.theme, THEMES, 'system')
      // «Системная» — это тема ОС/D SH: иначе цвета плашки берутся из пустых токенов
      // и получается серый фон вместо тёмного.
      if (chosen !== 'system') return chosen
      try {
        if (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark'
      } catch {
        // matchMedia может быть недоступен — считаем тему тёмной.
      }
      return 'light'
    }

    /** Normalize one computed CSS color to the #rrggbb / #aarrggbb the companion parses. */
    function hexColor(raw, fallback) {
      try {
        const value = String(raw ?? '').trim()
        if (value === '') return fallback
        const canvas = document.createElement('canvas')
        canvas.width = 1
        canvas.height = 1
        const context = canvas.getContext('2d')
        if (context === null) return fallback
        context.fillStyle = '#000000'
        context.fillStyle = value
        const normalized = context.fillStyle
        if (typeof normalized !== 'string') return fallback
        if (normalized.startsWith('#')) return normalized
        const match = /^rgba?\(([^)]+)\)$/u.exec(normalized)
        if (match === null) return fallback
        const parts = match[1].split(',').map(part => Number.parseFloat(part))
        const clamp = (input, max) => Math.max(0, Math.min(max, Math.round(input)))
        const red = clamp(parts[0] ?? 0, 255)
        const green = clamp(parts[1] ?? 0, 255)
        const blue = clamp(parts[2] ?? 0, 255)
        const alpha = parts.length > 3 ? Math.max(0, Math.min(1, parts[3] ?? 1)) : 1
        const two = input => input.toString(16).padStart(2, '0')
        if (alpha >= 1) return `#${two(red)}${two(green)}${two(blue)}`
        return `#${two(Math.round(alpha * 255))}${two(red)}${two(green)}${two(blue)}`
      } catch {
        return fallback
      }
    }

    /** Read a theme token off the document and return it as a companion-ready color. */
    function tokenColor(name, fallback) {
      try {
        const fromRoot = getComputedStyle(document.documentElement).getPropertyValue(name)
        if (fromRoot.trim() !== '') return hexColor(fromRoot, fallback)
        const fromBody = getComputedStyle(document.body).getPropertyValue(name)
        return hexColor(fromBody, fallback)
      } catch {
        return fallback
      }
    }

    function readSettings() {
      const next = { ...DEFAULTS }
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        if (raw === null) return next
        const parsed = JSON.parse(raw)
        if (parsed === null || typeof parsed !== 'object') return next
        if (typeof parsed.notifications === 'boolean') next.notifications = parsed.notifications
        if (typeof parsed.sound === 'boolean') next.sound = parsed.sound
        if (typeof parsed.theme === 'string') next.theme = pick(parsed.theme, THEMES, DEFAULTS.theme)
        if (typeof parsed.gameMode === 'boolean') next.gameMode = parsed.gameMode
        if (typeof parsed.subagentInChat === 'boolean') next.subagentInChat = parsed.subagentInChat
        if (typeof parsed.subagentChip === 'boolean') next.subagentChip = parsed.subagentChip
        if (typeof parsed.subagentChipPlacement === 'string') {
          next.subagentChipPlacement = pick(parsed.subagentChipPlacement, CHIP_PLACEMENTS, DEFAULTS.subagentChipPlacement)
        }
        if (typeof parsed.system === 'boolean') next.system = parsed.system
        if (typeof parsed.variant === 'string') next.variant = pick(parsed.variant, VARIANTS, DEFAULTS.variant)
        if (typeof parsed.textSize === 'number') next.textSize = pick(parsed.textSize, TEXT_SIZES, DEFAULTS.textSize)
        if (typeof parsed.fontFamily === 'string') next.fontFamily = pick(parsed.fontFamily, FONT_FAMILIES, DEFAULTS.fontFamily)
        if (typeof parsed.fontStyle === 'string') next.fontStyle = pick(parsed.fontStyle, FONT_STYLES, DEFAULTS.fontStyle)
        if (typeof parsed.position === 'string') next.position = pick(parsed.position, POSITIONS, DEFAULTS.position)
        if (typeof parsed.duration === 'number') next.duration = pick(parsed.duration, DURATIONS, DEFAULTS.duration)
        if (typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)) {
          next.volume = Math.max(0, Math.min(100, Math.round(parsed.volume)))
        }
      } catch {
        return { ...DEFAULTS }
      }
      return next
    }

    function readHistory() {
      try {
        const raw = window.localStorage.getItem(HISTORY_KEY)
        if (raw === null) return []
        const parsed = JSON.parse(raw)
        return Array.isArray(parsed) ? parsed.filter(entry => entry !== null && typeof entry === 'object').slice(0, HISTORY_LIMIT) : []
      } catch {
        return []
      }
    }

    /** Synthesized cues: no audio assets, no network, and silence instead of errors. */
    function createAudio() {
      let context
      let broken = false

      function ensure() {
        if (broken) return null
        try {
          if (context === undefined) {
            const Ctor = window.AudioContext ?? window.webkitAudioContext
            if (typeof Ctor !== 'function') {
              broken = true
              return null
            }
            context = new Ctor()
          }
          if (context.state === 'suspended') void context.resume().catch(() => {})
          return context
        } catch {
          broken = true
          return null
        }
      }

      /** Общий выход с компрессором: громко, но без хрипа. */
      let master
      function output(audio) {
        if (master !== undefined) return master
        const compressor = audio.createDynamicsCompressor()
        compressor.threshold.value = -14
        compressor.knee.value = 8
        compressor.ratio.value = 6
        compressor.attack.value = 0.003
        compressor.release.value = 0.18
        compressor.connect(audio.destination)
        master = compressor
        return compressor
      }

      function playTone(audio, spec, volume) {
        try {
          const start = audio.currentTime + spec.delay
          const oscillator = audio.createOscillator()
          const gain = audio.createGain()
          oscillator.type = spec.type
          oscillator.frequency.setValueAtTime(spec.freq, start)
          if (spec.glide !== undefined) oscillator.frequency.exponentialRampToValueAtTime(spec.glide, start + spec.duration)
          // Усиление: при 100% сигнал в 2.2 раза громче прежнего, выше — ещё громче.
          const peak = Math.max(0.0002, Math.min(0.98, spec.peak * volume * 2.2))
          gain.gain.setValueAtTime(0.0001, start)
          gain.gain.exponentialRampToValueAtTime(peak, start + 0.014)
          gain.gain.exponentialRampToValueAtTime(0.0001, start + spec.duration)
          oscillator.connect(gain)
          gain.connect(output(audio))
          oscillator.start(start)
          oscillator.stop(start + spec.duration + 0.04)
        } catch {
          // A refused or interrupted audio graph is not worth a visible error.
        }
      }

      function tone(spec, volume) {
        const audio = ensure()
        if (audio === null) return
        if (audio.state === 'running') { playTone(audio, spec, volume); return }
        // Браузер держит аудио на паузе до первого действия пользователя:
        // ждём разблокировки и только тогда играем.
        void audio.resume().then(() => { if (audio.state === 'running') playTone(audio, spec, volume) }).catch(() => {})
      }

      /** Разблокировать звук при первом действии пользователя. */
      function unlock() {
        const audio = ensure()
        if (audio !== null && audio.state === 'suspended') void audio.resume().catch(() => {})
      }
      try {
        for (const event of ['pointerdown', 'keydown', 'touchstart', 'focus']) {
          window.addEventListener(event, unlock, { passive: true })
        }
      } catch {
        // без разблокировки звук появится после первого клика по плашке
      }

      const SOUNDS = {
        done: [
          { freq: 523.25, delay: 0, duration: 0.38, type: 'sine', peak: 0.1 },
          { freq: 659.25, delay: 0.085, duration: 0.38, type: 'sine', peak: 0.09 },
          { freq: 783.99, delay: 0.17, duration: 0.55, type: 'sine', peak: 0.085 },
        ],
        attention: [
          { freq: 880, delay: 0, duration: 0.45, type: 'sine', peak: 0.075 },
          { freq: 1318.51, delay: 0.005, duration: 0.34, type: 'sine', peak: 0.032 },
          { freq: 880, delay: 0.26, duration: 0.5, type: 'sine', peak: 0.052 },
          { freq: 1318.51, delay: 0.265, duration: 0.38, type: 'sine', peak: 0.022 },
        ],
        error: [
          { freq: 392, delay: 0, duration: 0.26, type: 'triangle', peak: 0.09 },
          { freq: 311.13, delay: 0.17, duration: 0.55, type: 'triangle', peak: 0.085, glide: 261.63 },
        ],
      }

      function play(kind, volume) {
        const audio = ensure()
        if (audio === null) return
        const specs = SOUNDS[kind] ?? SOUNDS.done
        const run = () => {
          for (const spec of specs) tone(spec, volume)
        }
        if (audio.state === 'suspended') {
          void audio.resume().then(() => {
            if (audio.state === 'running') run()
          }).catch(() => {})
          return
        }
        run()
      }

      function dispose() {
        if (context !== undefined) {
          try {
            void context.close().catch(() => {})
          } catch {
            // Already closed.
          }
        }
        context = undefined
      }

      return { play, ensure, dispose }
    }

    /** One line for a duration in the active language. */
    function formatDuration(ms) {
      const total = Math.round(ms / 1000)
      if (!(total > 0)) return ''
      const seconds = total % 60
      const minutes = Math.floor(total / 60) % 60
      const hours = Math.floor(total / 3600)
      if (hours > 0) return `${hours} ${t('unitHour')} ${minutes} ${t('unitMin')}`
      if (minutes > 0) return seconds > 0 ? `${minutes} ${t('unitMin')} ${seconds} ${t('unitSec')}` : `${minutes} ${t('unitMin')}`
      return `${Math.max(1, seconds)} ${t('unitSec')}`
    }

    function formatClock(at) {
      try {
        return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      } catch {
        return ''
      }
    }

    /** The localized title, meta line and body for one record. */
    function describe(record) {
      const session = record.sessionTitle !== '' ? record.sessionTitle : t('untitledSession')
      if (record.subagent === true) {
        const agent = typeof record.agentTitle === 'string' && record.agentTitle !== '' ? record.agentTitle : t('subagentFallback')
        const parent = typeof record.parentTitle === 'string' && record.parentTitle !== '' ? record.parentTitle : t('untitledSession')
        const base = `${t('subagentBadge')} «${agent}» · ${t('subagentFrom')} «${parent}»`
        const duration = formatDuration(record.durationMs)
        return {
          title: record.kind === 'error' ? t('errorTitle') : t('doneTitle'),
          meta: duration === '' ? base : `${base} · ${t('doneIn', { duration })}`,
          body: record.kind === 'error' ? t('errorBody') : t('doneBody'),
        }
      }
      if (record.kind === 'done') {
        const duration = formatDuration(record.durationMs)
        return {
          title: t('doneTitle'),
          meta: duration === '' ? session : `${session} · ${t('doneIn', { duration })}`,
          body: t('doneBody'),
        }
      }
      if (record.kind === 'attention') {
        let body = t('questionBody')
        if (record.reason === 'approval') {
          body = record.tool !== '' ? t('approvalBody', { tool: record.tool }) : t('approvalBodyPlain')
        } else if (record.reason === 'plan') {
          body = t('planBody')
        } else if (record.reason === 'blocked') {
          body = t('blockedBody')
        } else if (record.question !== '') {
          body = record.question
        }
        return { title: t('attentionTitle'), meta: session, body }
      }
      let body = t('errorBody')
      if (record.reason === 'max-tokens') body = t('maxTokensBody')
      else if (record.message !== '') body = record.message
      return { title: t('errorTitle'), meta: session, body }
    }

    function Icon(props) {
      const size = Number(props.size) || 18
      const common = {
        width: size,
        height: size,
        viewBox: '0 0 20 20',
        fill: 'none',
        'aria-hidden': true,
        focusable: false,
      }
      if (props.kind === 'done') {
        return h('svg', common,
          h('circle', { cx: 10, cy: 10, r: 8, stroke: 'currentColor', strokeWidth: 1.5 }),
          h('path', {
            d: 'M6.4 10.2l2.5 2.5 4.8-5.1',
            stroke: 'currentColor',
            strokeWidth: 1.6,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          }))
      }
      if (props.kind === 'error') {
        return h('svg', common,
          h('circle', { cx: 10, cy: 10, r: 8, stroke: 'currentColor', strokeWidth: 1.5 }),
          h('path', { d: 'M10 5.9v4.8', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }),
          h('circle', { cx: 10, cy: 14.1, r: 0.9, fill: 'currentColor' }))
      }
      return h('svg', common,
        h('path', {
          d: 'M10 3.1a4.15 4.15 0 0 0-4.15 4.15c0 3.15-.9 4.15-1.55 4.85h11.4c-.65-.7-1.55-1.7-1.55-4.85A4.15 4.15 0 0 0 10 3.1Z',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M8.35 14.2a1.75 1.75 0 0 0 3.3 0',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
        }))
    }

    /** Эмодзи-иконка строки в левой панели (size задаёт хост: 16 или 18). */
    function NotifyPanelIcon(props) {
      const requested = Number(props?.size)
      const size = Number.isFinite(requested) && requested > 0 ? requested : 16
      return h('span', {
        'aria-hidden': true,
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: size,
          height: size,
          fontSize: Math.round(size * 0.95),
          lineHeight: 1,
        },
      }, '🔔')
    }

    /** One toast in the shape the settings chose. */
    function ToastCard(props) {
      const item = props.item
      const info = describe(item)
      /** Встроенный пример в настройках только показывает вид и не ловит фокус/клики. */
      const preview = props.preview === true
      const liveRole = preview ? undefined : item.kind === 'error' ? 'alert' : 'status'
      const textSize = pick(props.textSize, TEXT_SIZES, DEFAULTS.textSize)
      const fontChoice = pick(props.fontFamily, FONT_FAMILIES, DEFAULTS.fontFamily)
      const textStyle = pick(props.fontStyle, FONT_STYLES, DEFAULTS.fontStyle)
      /** Typography the settings chose, handed to CSS through custom properties. */
      const look = {
        '--dsh-ntf-font-size': `${textSize}px`,
        '--dsh-ntf-font-family': FONT_STACKS[fontChoice],
        '--dsh-ntf-font-style': textStyle === 'italic' ? 'italic' : 'normal',
        '--dsh-ntf-font-weight': textStyle === 'bold' ? '600' : '400',
        '--dsh-ntf-title-weight': textStyle === 'bold' ? '700' : '600',
      }
      const shape = props.variant === 'compact'
        ? ' dsh-ntf-compact'
        : props.variant === 'banner'
          ? ' dsh-ntf-banner'
          : ' dsh-ntf-card--rich'
      const className = `dsh-ntf-card${shape} dsh-ntf-kind-${item.kind} dsh-ntf-gradient${item.subagent === true ? ' is-subagent' : ''}${item.leaving ? ' is-leaving' : ''}`
      const kindShort = item.kind === 'error' ? t('kindShortError') : item.kind === 'attention' ? t('kindShortAttention') : t('kindShortDone')
      const kindBadge = h('span', { className: `dsh-ntf-kind-chip kind-${item.kind}` }, kindShort)
      const openable = !preview && item.sessionId !== ''
      const onOpen = event => {
        if (event !== undefined) event.stopPropagation()
        props.onOpen(item)
      }
      const keyboard = openable
        ? {
            tabIndex: 0,
            onKeyDown: event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                onOpen(event)
              }
            },
          }
        : {}
      // Пауза автоскрытия, пока пользователь читает тост, навёл курсор или
      // перешёл клавиатурой к его кнопкам; после ухода таймер досчитывает остаток.
      const pause = () => {
        if (typeof props.onPause === 'function') props.onPause(item.uid)
      }
      const resume = () => {
        if (typeof props.onResume === 'function') props.onResume(item.uid)
      }
      const hold = {
        onMouseEnter: pause,
        onMouseLeave: resume,
        onFocus: pause,
        onBlur: event => {
          const next = event?.relatedTarget
          const current = event?.currentTarget
          if (next !== undefined && next !== null && current !== undefined && current !== null
            && typeof current.contains === 'function' && current.contains(next)) return
          resume()
        },
      }
      const body = h('div', { className: 'dsh-ntf-banner-text' },
        h('div', { className: 'dsh-ntf-title' },
          info.title,
          item.count > 1 ? h('span', { className: 'dsh-ntf-count' }, `×${item.count}`) : null),
        h('div', { className: props.variant === 'card' ? 'dsh-ntf-meta' : 'dsh-ntf-banner-body' }, info.body))
      const close = preview ? null : h('button', {
        type: 'button',
        className: 'dsh-ntf-close',
        'aria-label': t('dismiss'),
        title: t('dismiss'),
        onClick: event => {
          event.stopPropagation()
          props.onClose(item.uid)
        },
      }, h('span', { 'aria-hidden': true }, '✕'))
      const mute = !preview && props.onMute
        ? h('button', {
            type: 'button',
            className: 'dsh-ntf-action dsh-ntf-mute' + (props.muted === true ? ' is-on' : ''),
            title: props.muted === true ? t('unmuteAction') : t('muteAction'),
            'aria-label': props.muted === true ? t('unmuteAction') : t('muteAction'),
            'aria-pressed': props.muted === true ? 'true' : 'false',
            onClick: event => {
              event.stopPropagation()
              props.onMute(props.muted === true ? 0 : 15)
            },
          }, props.muted === true ? '🔔' : '🔕')
        : null
      const progress = item.duration > 0 && !item.leaving
        ? h('span', { className: 'dsh-ntf-progress', style: { animationDuration: `${item.duration}ms` } })
        : null

      if (props.variant === 'compact') {
        return h('div', {
          className,
          'data-variant': props.variant,
          'data-theme': props.theme ?? 'system',
          'data-os': OS,
          role: liveRole,
          onClick: openable ? onOpen : undefined,
          style: { ...look, ...(openable ? { cursor: 'pointer' } : {}) },
          ...keyboard,
          ...hold,
        },
        h('span', { className: 'dsh-ntf-icon' }, h(Icon, { kind: item.kind, size: 16 })),
        h('div', { className: 'dsh-ntf-compact-body' },
          h('div', { className: 'dsh-ntf-title' },
            info.title,
            kindBadge,
            item.count > 1 ? h('span', { className: 'dsh-ntf-count' }, `×${item.count}`) : null),
          h('div', { className: 'dsh-ntf-inline' }, info.body)),
        close,
        mute,
        progress)
      }

      if (props.variant === 'banner') {
        return h('div', {
          className,
          'data-variant': props.variant,
          'data-theme': props.theme ?? 'system',
          'data-os': OS,
          role: liveRole,
          onClick: openable ? onOpen : undefined,
          style: { ...look, ...(openable ? { cursor: 'pointer' } : {}) },
          ...keyboard,
          ...hold,
        },
        h('span', { className: 'dsh-ntf-icon' }, h(Icon, { kind: item.kind })),
        h('div', { className: 'dsh-ntf-banner-text' },
          h('div', { className: 'dsh-ntf-title' },
            info.title,
            item.count > 1 ? h('span', { className: 'dsh-ntf-count' }, `×${item.count}`) : null),
          h('div', { className: 'dsh-ntf-banner-body' }, info.body)),
        openable
          ? h('button', { type: 'button', className: 'dsh-ntf-action', onClick: onOpen }, t('open'))
          : null,
        close,
        mute,
        progress)
      }

      return h('div', {
        className,
        'data-variant': props.variant,
        'data-theme': props.theme ?? 'system',
        'data-os': OS,
        role: liveRole,
        onClick: openable ? onOpen : undefined,
        style: look,
        ...keyboard,
        ...hold,
      },
      h('div', { className: 'dsh-ntf-head' },
        h('span', { className: 'dsh-ntf-icon' }, h(Icon, { kind: item.kind })),
        h('div', { className: 'dsh-ntf-heading' },
          h('div', { className: 'dsh-ntf-title' },
            info.title,
            item.count > 1 ? h('span', { className: 'dsh-ntf-count' }, `×${item.count}`) : null),
          h('div', { className: 'dsh-ntf-meta' }, info.meta)),
        close),
      h('p', { className: 'dsh-ntf-body' }, info.body),
      h('div', { className: 'dsh-ntf-foot' },
        openable
          ? h('button', { type: 'button', className: 'dsh-ntf-action', onClick: onOpen }, t('open'))
          : null,
        mute,
        h('span', { className: 'dsh-ntf-time' }, formatClock(item.at))),
      progress)
    }

    /**
     * Одна серая плашка единого канала: полоса тона 3px слева, заголовок, текст
     * и действия. Единственное поддерживаемое действие — перезагрузка страницы.
     */
    function PushPlate(props) {
      const plate = props.plate
      const reload = plate.actions.filter(action => action.type === 'reload')
      return h('div', {
        className: `dsh-ntf-plate dsh-ntf-plate-${plate.tone}`,
        role: plate.tone === 'error' ? 'alert' : 'status',
        'data-source': plate.source,
      },
      h('div', { className: 'dsh-ntf-plate-body' },
        h('div', { className: 'dsh-ntf-plate-title' }, plate.title),
        plate.message === '' ? null : h('p', { className: 'dsh-ntf-plate-text' }, plate.message),
        reload.length === 0
          ? null
          : h('div', { className: 'dsh-ntf-plate-actions' }, reload.map(action =>
              h('button', {
                key: action.id,
                type: 'button',
                className: 'dsh-ntf-plate-btn',
                onClick: () => props.onReload(),
              }, action.label === '' ? t('reloadPage') : action.label)))),
      h('button', {
        type: 'button',
        className: 'dsh-ntf-plate-close',
        'aria-label': t('dismiss'),
        title: t('dismiss'),
        onClick: () => props.onClose(plate.source),
      }, h('span', { 'aria-hidden': true }, '✕')))
    }

    /** Свёрнут ли чип субагентов; выбор запоминается между перезагрузками. */
    function readChipCollapsed() {
      try {
        return window.localStorage.getItem(CHIP_COLLAPSED_KEY) === '1'
      } catch {
        return false
      }
    }

    function writeChipCollapsed(collapsed) {
      try {
        window.localStorage.setItem(CHIP_COLLAPSED_KEY, collapsed ? '1' : '0')
      } catch {
        // Закрытое хранилище не должно ломать индикатор.
      }
    }

    /** Длительность в коротком виде: «12 с», «2 м 14 с», «1 ч 5 м». */
    function formatSubagentDuration(ms) {
      const total = Math.max(0, Math.round((Number.isFinite(ms) ? ms : 0) / 1000))
      if (total < 60) return `${total} ${t('subagentUnitSecond')}`
      const minutes = Math.floor(total / 60)
      const seconds = total % 60
      if (minutes < 60) {
        return seconds === 0
          ? `${minutes} ${t('subagentUnitMinute')}`
          : `${minutes} ${t('subagentUnitMinute')} ${seconds} ${t('subagentUnitSecond')}`
      }
      const hours = Math.floor(minutes / 60)
      const rest = minutes % 60
      return rest === 0
        ? `${hours} ${t('subagentUnitHour')}`
        : `${hours} ${t('subagentUnitHour')} ${rest} ${t('subagentUnitMinute')}`
    }

    /** Человеческая причина ошибки/остановки субагента. */
    function subagentReasonText(run) {
      let label = ''
      if (run.reason === 'max-tokens') label = t('subagentReasonMaxTokens')
      else if (run.reason === 'aborted') label = t('subagentReasonAborted')
      else if (run.reason === 'blocked') label = t('subagentReasonBlocked')
      else if (run.reason === 'interrupted') label = t('subagentReasonInterrupted')
      else if (run.reason === 'error') label = t('subagentReasonError')
      if (run.message === '') return label
      return label === '' ? run.message : `${label}: ${run.message}`
    }

    /**
     * Постоянный индикатор субагентов. `place` — 'dock' (строка под полем ввода,
     * ничего не перекрывает) или 'corner' (плавающая плашка в углу оверлея).
     * Клик по тексту открывает карточку с запусками, шеврон сворачивает текст
     * до счётчика «работают · завершено»; выбор хранится в localStorage.
     */
    function SubagentChip(props) {
      const controller = props.controller
      useStore(controller.localeTick)
      const settings = useStore(controller.settings)
      const subagents = useStore(controller.subagentStats)
      const runs = useStore(controller.subagentRuns)
      const panel = useStore(controller.subagentPanel)
      const [collapsed, setCollapsed] = React.useState(readChipCollapsed)
      const [, setTick] = React.useState(0)
      const rootRef = React.useRef(null)
      const place = props.place === 'corner' ? 'corner' : 'dock'
      const placement = pick(settings.subagentChipPlacement, CHIP_PLACEMENTS, DEFAULTS.subagentChipPlacement)
      const cornerPosition = pick(settings.position, POSITIONS, DEFAULTS.position)
      const chipEnabled = settings.subagentChip !== false
      const open = panel.open === true && chipEnabled && placement === place
      React.useEffect(() => {
        if (!open || subagents.active === 0) return undefined
        const timer = setInterval(() => setTick(value => value + 1), 1000)
        return () => clearInterval(timer)
      }, [open, subagents.active])
      React.useEffect(() => {
        if (!open) return undefined
        const onKey = (event) => {
          if (event.key === 'Escape') controller.setSubagentPanel({ open: false })
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [open, controller])
      React.useEffect(() => {
        if (!open) return undefined
        const onPointerDown = (event) => {
          const root = rootRef.current
          if (root !== null && root !== undefined && event.target instanceof Node && root.contains(event.target)) return
          controller.setSubagentPanel({ open: false })
        }
        document.addEventListener('pointerdown', onPointerDown)
        return () => document.removeEventListener('pointerdown', onPointerDown)
      }, [open, controller])
      if (!chipEnabled || placement !== place) return null
      if (!(subagents.active > 0 || subagents.completed > 0)) return null
      const full = t('subagentChip', {
        active: String(subagents.active),
        working: subagents.active === 1 ? t('subagentWorkingOne') : t('subagentWorkingMany'),
        completed: String(subagents.completed),
        done: t('subagentDone'),
      })
      const compact = t('subagentChipCompact', {
        active: String(subagents.active),
        completed: String(subagents.completed),
      })
      const toggle = () => {
        const next = !collapsed
        setCollapsed(next)
        writeChipCollapsed(next)
      }
      const toggleOpen = () => {
        if (open) {
          controller.setSubagentPanel({ open: false })
          return
        }
        controller.setSubagentPanel({ open: true, showDone: false })
      }
      const showCompact = collapsed === true
      const activeRuns = runs.filter(run => run.status === 'running')
      const failedRuns = runs.filter(run => run.status === 'failed')
      const doneRuns = runs.filter(run => run.status === 'done')
      const doneCount = subagents.completed
      const showDone = panel.showDone === true
      const now = Date.now()

      /** Одна строка субагента в карточке. */
      const renderRun = (run) => {
        const waiting = run.status === 'running' && run.waiting === true
        const stateClass = run.status === 'failed'
          ? 'is-failed'
          : run.status === 'done'
            ? 'is-done'
            : waiting ? 'is-waiting' : 'is-running'
        const mark = run.status === 'failed' ? '✗' : run.status === 'done' ? '✓' : waiting ? '⏳' : '●'
        const name = run.name !== '' ? run.name : t('subagentNoName')
        const stateLabel = run.status === 'failed'
          ? t('subagentStateFailed')
          : run.status === 'done'
            ? t('subagentStateDone')
            : waiting ? t('subagentStateWaiting') : t('subagentStateRunning')
        const detail = run.status === 'failed' ? subagentReasonText(run) : ''
        const duration = formatSubagentDuration(run.status === 'running' ? Math.max(0, now - run.startedAt) : run.durationMs)
        const meta = [h('span', { key: 'state', className: 'dsh-ntf-subagent-state' }, stateLabel)]
        if (detail !== '') meta.push(h('span', { key: 'reason', className: 'dsh-ntf-subagent-reason' }, detail))
        if (run.model !== '') {
          meta.push(h('span', {
            key: 'model',
            className: 'dsh-ntf-subagent-model',
            title: run.provider !== '' ? `${run.provider} / ${run.model}` : run.model,
          }, run.model))
        }
        if (run.depth > 1) meta.push(h('span', { key: 'nested', className: 'dsh-ntf-subagent-nested' }, t('subagentNested')))
        return h('li', {
          key: run.id,
          className: `dsh-ntf-subagent ${stateClass}${run.depth > 1 ? ' is-nested' : ''}`,
          style: run.depth > 1 ? { paddingLeft: 6 + (run.depth - 1) * 14 } : undefined,
        },
        h('span', { className: 'dsh-ntf-subagent-mark', 'aria-hidden': 'true' }, mark),
        h('span', { className: 'dsh-ntf-subagent-main' },
          h('span', { className: 'dsh-ntf-subagent-name', title: name }, name),
          h('span', { className: 'dsh-ntf-subagent-meta' }, meta)),
        h('span', { className: 'dsh-ntf-subagent-time' }, duration))
      }

      // Карточка всегда прижата к правому краю чипа в доке и в правых углах —
      // так она остаётся в колонке чата при любой ширине подписи. В углах
      // слева прижимаем к левому краю. Над чипом внизу экрана, под чипом сверху.
      const panelAbove = place === 'dock' ? true : cornerPosition.startsWith('bottom')
      const panelRight = place === 'dock' ? true : cornerPosition.endsWith('right')

      const panelNode = open === false ? null : [
        h('div', {
          key: 'pop',
          className: `dsh-ntf-subagents-pop is-${panelAbove ? 'above' : 'below'} is-${panelRight ? 'right' : 'left'}`,
          role: 'dialog',
          'aria-label': t('subagentPanelTitle'),
        },
        h('div', { className: 'dsh-ntf-subagents-pop-head' },
          h('span', { className: 'dsh-ntf-subagents-pop-title' }, t('subagentPanelTitle')),
          h('button', {
            type: 'button',
            className: 'dsh-ntf-subagents-pop-close',
            'aria-label': t('subagentClose'),
            title: t('subagentClose'),
            onClick: () => controller.setSubagentPanel({ open: false }),
          }, h('span', { 'aria-hidden': 'true' }, '✕'))),
        h('ul', { className: 'dsh-ntf-subagents-list' },
          activeRuns.map(run => renderRun(run)),
          failedRuns.map(run => renderRun(run)),
          doneCount > 0
            ? h('li', { key: 'done-fold' },
                h('button', {
                  type: 'button',
                  className: 'dsh-ntf-subagents-done-toggle',
                  'aria-expanded': showDone ? 'true' : 'false',
                  onClick: () => controller.setSubagentPanel({ showDone: !showDone }),
                },
                h('span', { className: 'dsh-ntf-subagent-mark', 'aria-hidden': 'true' }, '✓'),
                h('span', { className: 'dsh-ntf-subagents-done-label' }, t('subagentDoneFold', { count: String(doneCount) })),
                h('span', { className: 'dsh-ntf-subagents-chevron', 'aria-hidden': 'true' }, showDone ? '▾' : '▸')))
            : null,
          doneCount > 0 && showDone
            ? (doneRuns.length > 0
                ? doneRuns.map(run => renderRun(run))
                : [h('li', { key: 'done-empty' }, h('p', { className: 'dsh-ntf-subagents-empty' }, t('subagentDoneEmpty')))])
            : null),
        h('div', { className: 'dsh-ntf-subagents-pop-foot' },
          h('button', {
            type: 'button',
            className: 'dsh-ntf-subagents-pop-action',
            onClick: toggle,
          }, t(collapsed ? 'subagentPanelExpand' : 'subagentPanelCollapse')))),
      ]

      return h('span', {
        ref: rootRef,
        className: `dsh-ntf-subagents${subagents.active > 0 ? '' : ' is-idle'}${place === 'dock' ? ' is-dock' : ''}${collapsed ? ' is-collapsed' : ''}${open ? ' is-open' : ''}`,
        role: 'status',
      },
      h('button', {
        type: 'button',
        className: 'dsh-ntf-subagents-btn',
        'aria-label': `${full} — ${t('subagentOpenDetails')}`,
        'aria-haspopup': 'dialog',
        'aria-expanded': open ? 'true' : 'false',
        title: `${full} — ${t('subagentOpenDetails')}`,
        onClick: toggleOpen,
      },
      h('span', { className: 'dsh-ntf-subagents-dot', 'aria-hidden': 'true' }),
      h('span', { className: 'dsh-ntf-subagents-text', 'data-text': showCompact ? 'compact' : 'full' }, showCompact ? compact : full)),
      h('button', {
        type: 'button',
        className: 'dsh-ntf-subagents-fold',
        'aria-label': t(collapsed ? 'subagentChipExpand' : 'subagentChipCollapse'),
        title: t(collapsed ? 'subagentChipExpand' : 'subagentChipCollapse'),
        onClick: toggle,
      }, h('span', { className: 'dsh-ntf-subagents-chevron', 'aria-hidden': 'true' }, collapsed ? '▸' : '▾')),
      panelNode)
    }

    /** The frame-wide stack; the overlay layer stays click-through around each card. */
    function ToastLayer(props) {
      const controller = props.controller
      useStore(controller.localeTick)
      const settings = useStore(controller.settings)
      const items = useStore(controller.toasts)
      const plates = useStore(controller.plates)
      const variant = pick(settings.variant, VARIANTS, DEFAULTS.variant)
      const position = pick(settings.position, POSITIONS, DEFAULTS.position)
      const theme = resolvedTheme(settings)
      const textSize = pick(settings.textSize, TEXT_SIZES, DEFAULTS.textSize)
      const fontFamily = pick(settings.fontFamily, FONT_FAMILIES, DEFAULTS.fontFamily)
      const fontStyle = pick(settings.fontStyle, FONT_STYLES, DEFAULTS.fontStyle)
      return h('div', {
        className: `dsh-ntf-layer dsh-ntf-pos-${position}`,
        'aria-live': 'polite',
        'aria-atomic': 'false',
      },
      h('style', null, CSS),
      h(SubagentChip, { controller, place: 'corner' }),
      plates.map(plate => h(PushPlate, {
        key: `push:${plate.source}`,
        plate,
        onClose: controller.dismissPlate,
        onReload: controller.reloadPage,
      })),
      items.map(item => h(ToastCard, {
        key: item.uid,
        item,
        variant,
        theme,
        textSize,
        fontFamily,
        fontStyle,
        onClose: controller.dismiss,
        onMute: controller.muteSound,
        onPause: controller.pauseToast,
        onResume: controller.resumeToast,
        muted: Date.now() < (settings.mutedUntil ?? 0),
        onOpen: controller.openFromToast,
      })))
    }

    /**
     * Invisible passenger in the conversation body: while this chat is on screen
     * the Host receives its id, and switching away clears it. Rendering nothing
     * keeps the dock visually unchanged.
     */
    function SessionTracker(props) {
      const sessionId = props.sessionId
      const controller = props.controller
      React.useEffect(() => {
        if (typeof sessionId !== 'string' || sessionId === '') return undefined
        controller.setActiveSession(sessionId)
        return () => controller.clearActiveSession(sessionId)
      }, [sessionId, controller])
      return null
    }

    function Switch(props) {
      return h('button', {
        type: 'button',
        role: 'switch',
        className: `dsh-ntf-switch${props.checked ? ' is-on' : ''}`,
        'aria-checked': props.checked ? 'true' : 'false',
        'aria-label': props.label,
        title: props.title ?? props.label,
        disabled: props.disabled === true,
        onClick: () => props.onChange(!props.checked),
      }, h('span', { className: 'dsh-ntf-knob' }))
    }

    function Segmented(props) {
      return h('div', { className: 'dsh-ntf-seg', role: 'group', 'aria-label': props.label },
        props.options.map(option => h('button', {
          key: option.value,
          type: 'button',
          className: `dsh-ntf-seg-btn${option.value === props.value ? ' is-on' : ''}`,
          'aria-pressed': option.value === props.value,
          title: option.title ?? option.label,
          onClick: () => props.onChange(option.value),
        }, option.label)))
    }

    function Row(props) {
      return h('div', { className: 'dsh-ntf-row' },
        h('div', { className: 'dsh-ntf-row-text' },
          h('div', { className: 'dsh-ntf-row-title' }, props.title),
          props.description === undefined ? null : h('div', { className: 'dsh-ntf-row-desc' }, props.description)),
        h('div', { className: 'dsh-ntf-row-control' }, props.children))
    }

    /** The one-line status the Updates group shows for the current state. */
    function updateStatusText(state) {
      if (state.status === 'checking') return t('updateChecking')
      if (state.status === 'installing') return t('updateInstalling')
      if (state.status === 'installed') return t('updateInstalled', { version: state.latest || state.current })
      if (state.status === 'available') {
        if (state.installError !== '') return t('updateInstallFailed', { reason: state.installError })
        return t('updateAvailable', { version: state.latest })
      }
      if (state.status === 'error') return t('updateFailed', { reason: state.error })
      if (state.checkedAt > 0) return t('updateUpToDate')
      return t('updateNever')
    }

    /** Поля трёх групп настроек: черновик и сохранённые значения сравниваются по ним. */
    const GROUP_KEYS = {
      appearance: ['theme', 'variant', 'textSize', 'fontFamily', 'fontStyle'],
      behavior: ['position', 'duration', 'sound', 'volume', 'gameMode'],
      events: ['notifications', 'subagentInChat', 'subagentChip', 'subagentChipPlacement', 'system'],
    }

    /** Есть ли несохранённые правки в перечисленных полях. */
    function groupDirty(draft, saved, keys) {
      return keys.some((key) => draft[key] !== saved[key])
    }

    /** Патч только из перечисленных полей — сохраняется одна группа. */
    function groupPatch(source, keys) {
      const patch = {}
      for (const key of keys) patch[key] = source[key]
      return patch
    }

    /** Свёрнутый раздел: заголовок-кнопка, бейдж и тело, скрытое атрибутом `hidden`. */
    function Accordion(props) {
      const storageKey = typeof props.storageKey === 'string' ? props.storageKey : ''
      const [open, setOpen] = React.useState(() => {
        if (typeof props.defaultOpen === 'boolean') return props.defaultOpen
        if (storageKey === '') return false
        try {
          return window.localStorage.getItem(storageKey) === '1'
        } catch {
          return false
        }
      })
      const toggle = () => {
        const next = open !== true
        if (storageKey !== '') {
          try {
            window.localStorage.setItem(storageKey, next ? '1' : '0')
          } catch {
            // Приватный режим: раздел всё равно раскроется в текущей вкладке.
          }
        }
        setOpen(next)
      }
      return h('section', { className: `dsh-ntf-acc${props.tone === 'danger' ? ' is-danger' : ''}` },
        h('button', {
          type: 'button',
          className: 'dsh-ntf-acc-toggle',
          'aria-expanded': open === true ? 'true' : 'false',
          title: props.title,
          onClick: toggle,
        },
          h('span', { className: 'dsh-ntf-acc-chevron', 'aria-hidden': 'true' }, open === true ? '▾' : '▸'),
          h('span', { className: 'dsh-ntf-acc-title' }, props.title),
          typeof props.badge === 'string' && props.badge !== ''
            ? h('span', { className: 'dsh-ntf-acc-badge' }, props.badge)
            : null),
        h('div', { className: 'dsh-ntf-acc-body', hidden: open !== true }, props.children))
    }

    /** Ряд «есть изменения» + «Отменить»/«Сохранить» внутри карточки настроек. */
    function SaveBar(props) {
      const dirty = props.dirty === true
      return h('div', { className: 'dsh-ntf-savebar' },
        h('span', {
          className: dirty ? 'dsh-ntf-savebar-badge is-dirty' : 'dsh-ntf-savebar-badge',
          role: 'status',
        }, dirty ? t('unsaved') : t('noChanges')),
        h('div', { className: 'dsh-ntf-savebar-actions' },
          h('button', {
            type: 'button',
            className: 'dsh-ntf-save',
            disabled: !dirty || props.busy === true,
            title: t('revertHint'),
            onClick: props.onRevert,
          }, t('revert')),
          h('button', {
            type: 'button',
            className: 'dsh-ntf-save is-primary',
            disabled: !dirty || props.busy === true,
            title: t('saveHint'),
            onClick: props.onSave,
          }, t('saveSettings'))))
    }

    function SettingsPage(props) {
      const controller = props.controller
      useStore(controller.localeTick)
      const settings = useStore(controller.settings)
      const history = useStore(controller.history)
      const permission = useStore(controller.permission)
      const nativeAvailable = useStore(controller.nativeState)
      const update = useStore(controller.updateState)
      const subagents = useStore(controller.subagentStats)
      const updateBusy = update.status === 'checking' || update.status === 'installing'
      const [draft, setDraft] = React.useState(() => ({ ...DEFAULTS, ...settings }))
      const [previewOpen, setPreviewOpen] = React.useState(false)
      const [clearArmed, setClearArmed] = React.useState(false)
      const clearTimer = React.useRef(undefined)
      const disarmClear = () => {
        if (clearTimer.current !== undefined) {
          clearTimeout(clearTimer.current)
          clearTimer.current = undefined
        }
      }
      React.useEffect(() => () => { disarmClear() }, [])
      React.useEffect(() => {
        // The page may have been open for hours; read the current status.
        void controller.refreshUpdate()
      }, [controller])
      // Хост мог прислать новые настройки из другой вкладки: черновик
      // подтягивается, пока в нём нет несохранённых правок.
      React.useEffect(() => {
        setDraft((current) => {
          const nextSaved = { ...DEFAULTS, ...settings }
          const hasEdits = Object.keys(GROUP_KEYS).some((group) => groupDirty(current, nextSaved, GROUP_KEYS[group]))
          return hasEdits ? current : nextSaved
        })
      }, [settings])
      const saved = { ...DEFAULTS, ...settings }
      /** Правка черновика: применяется кнопкой «Сохранить» в своей группе. */
      const edit = (patch) => setDraft((current) => ({ ...current, ...patch }))
      /** Откатить поля группы к сохранённым значениям. */
      const revertGroup = (keys) => setDraft((current) => ({ ...current, ...groupPatch(saved, keys) }))
      /** Сохранить поля одной группы: controller.update пишет их на диск. */
      const saveGroup = (keys) => controller.update(groupPatch(draft, keys))
      const dirty = {
        appearance: groupDirty(draft, saved, GROUP_KEYS.appearance),
        behavior: groupDirty(draft, saved, GROUP_KEYS.behavior),
        events: groupDirty(draft, saved, GROUP_KEYS.events),
      }
      const variant = pick(draft.variant, VARIANTS, DEFAULTS.variant)
      const position = pick(draft.position, POSITIONS, DEFAULTS.position)
      const duration = pick(draft.duration, DURATIONS, DEFAULTS.duration)
      const textSize = pick(draft.textSize, TEXT_SIZES, DEFAULTS.textSize)
      const fontFamily = pick(draft.fontFamily, FONT_FAMILIES, DEFAULTS.fontFamily)
      const fontStyle = pick(draft.fontStyle, FONT_STYLES, DEFAULTS.fontStyle)
      const systemSupported = typeof Notification === 'function'
      const systemHint = !systemSupported
        ? t('systemUnsupported')
        : permission === 'granted'
          ? t('systemGranted')
          : permission === 'denied'
            ? t('systemDenied')
            : null

      return h('section', { className: `dsh-ntf-settings${props.embedded === true ? ' dsh-ntf-settings-embedded' : ''}` },
        h('style', null, CSS),
        h('div', { className: 'dsh-ntf-settings-scroll' },
          h('div', {
            className: 'dsh-ntf-settings-inner',
            style: { width: '100%', maxWidth: 960, margin: '0 auto', padding: '24px 28px 40px', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 16 },
          },
            h('header', { className: 'dsh-ntf-page-head' },
              h('span', { className: 'dsh-ntf-page-icon', 'aria-hidden': 'true' }, '🔔'),
              h('div', { className: 'dsh-ntf-page-text' },
                h('h1', { className: 'dsh-ntf-page-title' }, t('sectionTitle')),
                h('p', { className: 'dsh-ntf-page-sub' }, t('pageSubtitle'))),
              h('div', { className: 'dsh-ntf-page-actions' },
                h('span', { className: `dsh-ntf-chip${settings.notifications === true ? '' : ' is-off'}`, role: 'status' },
                  h('span', { className: 'dsh-ntf-chip-dot' }),
                  settings.notifications === true ? t('pageChipOn') : t('pageChipOff')),
                subagents.active > 0 || subagents.completed > 0
                  ? h('span', { className: `dsh-ntf-subagents${subagents.active > 0 ? '' : ' is-idle'}`, role: 'status' },
                      h('span', { className: 'dsh-ntf-subagents-dot', 'aria-hidden': 'true' }),
                      t('subagentChip', {
                        active: String(subagents.active),
                        working: subagents.active === 1 ? t('subagentWorkingOne') : t('subagentWorkingMany'),
                        completed: String(subagents.completed),
                        done: t('subagentDone'),
                      }))
                  : null,
                h('button', {
                  type: 'button',
                  className: 'dsh-ntf-refresh',
                  title: t('pageRefreshHint'),
                  'aria-label': t('pageRefresh'),
                  onClick: () => { void controller.refreshPage() },
                }, t('pageRefresh')))),
            // Полное описание — в подсказке: на виду одна короткая строка.
            h('p', { className: 'dsh-ntf-lead', title: t('settingsLead') }, t('settingsLeadShort')),
            // Группа «События»: что показывать; разрешение — после включения системы.
            h('section', { className: 'dsh-ntf-group' },
              h('h2', { className: 'dsh-ntf-group-title' }, t('groupEvents')),
              h('p', { className: 'dsh-ntf-note' }, t('groupEventsHint')),
              h('div', { className: 'dsh-ntf-group-body' },
                h(Row, { title: t('notifications'), description: t('notificationsHint') },
                  h(Switch, {
                    checked: draft.notifications === true,
                    label: t('notifications'),
                    onChange: value => edit({ notifications: value }),
                  })),
                h(Row, { title: t('subagentInChat'), description: t('subagentInChatHint') },
                  h(Switch, {
                    checked: draft.subagentInChat === true,
                    label: t('subagentInChat'),
                    onChange: value => edit({ subagentInChat: value }),
                  })),
                h(Row, { title: t('subagentChipLabel'), description: t('subagentChipHint') },
                  h(Switch, {
                    checked: draft.subagentChip !== false,
                    label: t('subagentChipLabel'),
                    onChange: value => edit({ subagentChip: value }),
                  })),
                h(Row, { title: t('subagentChipPlacementLabel'), description: t('subagentChipPlacementHint') },
                  h(Segmented, {
                    label: t('subagentChipPlacementLabel'),
                    value: pick(draft.subagentChipPlacement, CHIP_PLACEMENTS, DEFAULTS.subagentChipPlacement),
                    onChange: value => edit({ subagentChipPlacement: value }),
                    options: [
                      { value: 'dock', label: t('subagentChipPlacementDock'), title: t('subagentChipPlacementHint') },
                      { value: 'corner', label: t('subagentChipPlacementCorner'), title: t('subagentChipPlacementHint') },
                    ],
                  })),
                h(Row, { title: t('system'), description: t('systemHint') },
                  h(Switch, {
                    checked: draft.system === true,
                    disabled: !systemSupported || permission === 'denied',
                    label: t('system'),
                    onChange: value => {
                      edit({ system: value })
                      if (value && permission === 'default') controller.requestPermission()
                    },
                  })),
                draft.system !== true
                  ? h('p', { className: 'dsh-ntf-note' }, t('systemOffHint'))
                  : null,
                draft.system === true && systemHint !== null
                  ? h('p', { className: 'dsh-ntf-note' }, systemHint)
                  : null,
                draft.system === true && systemSupported && permission === 'default'
                  ? h('p', { className: 'dsh-ntf-note' },
                      h('button', {
                        type: 'button',
                        className: 'dsh-ntf-link',
                        title: t('permissionHint'),
                        onClick: () => controller.requestPermission(),
                      }, t('systemAsk')))
                  : null),
              h(SaveBar, {
                dirty: dirty.events,
                onSave: () => saveGroup(GROUP_KEYS.events),
                onRevert: () => revertGroup(GROUP_KEYS.events),
              })),
            h('section', { className: 'dsh-ntf-group' },
              h('h2', { className: 'dsh-ntf-group-title' }, t('groupHistory')),
              history.length === 0
                ? h('p', { className: 'dsh-ntf-empty' }, t('historyEmpty'))
                : h('ul', { className: 'dsh-ntf-history' },
                    history.map(entry => {
                      const info = describe(entry)
                      const openable = typeof entry.sessionId === 'string' && entry.sessionId !== ''
                      return h('li', { key: entry.uid ?? `${entry.at}-${entry.kind}` },
                        h('button', {
                          type: 'button',
                          className: `dsh-ntf-history-row dsh-ntf-kind-${entry.kind}`,
                          disabled: !openable,
                          title: openable ? t('historyOpenHint') : `${info.title} — ${info.body}`,
                          onClick: openable ? () => controller.openFromToast(entry) : undefined,
                        },
                        h('span', { className: 'dsh-ntf-history-dot' }),
                        h('span', { className: 'dsh-ntf-history-text' }, `${info.title} — ${info.body}`),
                        h('span', { className: 'dsh-ntf-history-time' }, formatClock(entry.at))))
                    }))),
            // «Дополнительно»: оформление, поведение, обновления и нативная карточка — свёрнуто.
            h(Accordion, {
              storageKey: MORE_OPEN_KEY,
              title: t('moreTitle'),
              badge: update.status === 'available' ? t('updateNow') : '',
            },
              h('p', { className: 'dsh-ntf-note' }, t('moreHint')),
              // Группа «Оформление»: тема, шрифт и размер; превью тоста свёрнуто.
              h('section', { className: 'dsh-ntf-group' },
                h('h2', { className: 'dsh-ntf-group-title' }, t('groupLook')),
                h('div', { className: 'dsh-ntf-look' },
                  h('div', { className: 'dsh-ntf-look-row' },
                    h('label', { className: 'dsh-ntf-row-title', htmlFor: 'dsh-ntf-theme' }, t('themeLabel')),
                    h('select', {
                      id: 'dsh-ntf-theme',
                      className: 'dsh-ntf-select',
                      value: pick(draft.theme, THEMES, 'system'),
                      'aria-label': t('themeLabel'),
                      title: t('themeLabel'),
                      onChange: event => edit({ theme: pick(event.target.value, THEMES, 'system') }),
                    },
                    h('option', { value: 'system' }, t('themeSystem')),
                    h('option', { value: 'dark' }, t('themeDark')),
                    h('option', { value: 'light' }, t('themeLight')))),
                  h('p', { className: 'dsh-ntf-note', style: { padding: '0 0 10px' } }, t('themeHint')),
                  h('div', { className: 'dsh-ntf-look-row' },
                    h('span', { className: 'dsh-ntf-row-title', title: t('variantHint') }, t('variant')),
                    h(Segmented, {
                      label: t('variant'),
                      value: variant,
                      onChange: value => edit({ variant: value }),
                      options: [
                        { value: 'compact', label: t('variantCompact') },
                        { value: 'card', label: t('variantCard') },
                        { value: 'banner', label: t('variantBanner') },
                      ],
                    })),
                  h('div', { className: 'dsh-ntf-look-row' },
                    h('span', { className: 'dsh-ntf-row-title', title: t('textSizeHint') }, t('textSize')),
                    h(Segmented, {
                      label: t('textSize'),
                      value: textSize,
                      onChange: value => edit({ textSize: value }),
                      options: [
                        { value: 12, label: t('textSizeSmall') },
                        { value: 13, label: t('textSizeNormal') },
                        { value: 15, label: t('textSizeLarge') },
                        { value: 17, label: t('textSizeHuge') },
                      ],
                    })),
                  h('div', { className: 'dsh-ntf-look-row' },
                    h('label', { className: 'dsh-ntf-row-title', htmlFor: 'dsh-ntf-font', title: t('fontFamilyHint') }, t('fontFamily')),
                    h('select', {
                      id: 'dsh-ntf-font',
                      className: 'dsh-ntf-select',
                      value: fontFamily,
                      'aria-label': t('fontFamily'),
                      title: t('fontFamilyHint'),
                      onChange: event => edit({ fontFamily: pick(event.target.value, FONT_FAMILIES, DEFAULTS.fontFamily) }),
                    },
                    h('option', { value: 'system' }, t('fontSystem')),
                    h('option', { value: 'sans' }, t('fontSans')),
                    h('option', { value: 'serif' }, t('fontSerif')),
                    h('option', { value: 'mono' }, t('fontMono')))),
                  h('div', { className: 'dsh-ntf-look-row' },
                    h('span', { className: 'dsh-ntf-row-title', title: t('fontStyleHint') }, t('fontStyle')),
                    h(Segmented, {
                      label: t('fontStyle'),
                      value: fontStyle,
                      onChange: value => edit({ fontStyle: value }),
                      options: [
                        { value: 'normal', label: t('styleNormal') },
                        { value: 'bold', label: t('styleBold') },
                        { value: 'italic', label: t('styleItalic') },
                      ],
                    })),
                  h('button', {
                    type: 'button',
                    className: 'dsh-ntf-preview-toggle',
                    'aria-expanded': previewOpen === true ? 'true' : 'false',
                    title: t('exampleToggleHint'),
                    onClick: () => setPreviewOpen(previewOpen !== true),
                  }, previewOpen === true ? t('hideExample') : t('showExample')),
                  h('div', { className: 'dsh-ntf-preview-body', hidden: previewOpen !== true },
                    h('p', { className: 'dsh-ntf-note' }, t('previewHint')),
                    h('div', { className: 'dsh-ntf-stage', 'data-pos': position },
                      h(ToastCard, {
                        item: {
                          uid: 'style-preview',
                          kind: 'done',
                          sessionId: 'preview',
                          sessionTitle: t('previewSession'),
                          reason: '',
                          tool: '',
                          question: '',
                          message: '',
                          durationMs: 120_000,
                          at: Date.now(),
                          duration,
                          count: 1,
                          leaving: false,
                          sticky: false,
                          unseen: false,
                        },
                        variant,
                        theme: resolvedTheme(draft),
                        textSize,
                        fontFamily,
                        fontStyle,
                        preview: true,
                      })),
                    h('div', { className: 'dsh-ntf-previews' },
                      h('button', {
                        type: 'button',
                        className: 'dsh-ntf-preview dsh-ntf-kind-done',
                        title: t('previewDone'),
                        onClick: () => controller.preview('done'),
                      }, h('span', { className: 'dsh-ntf-preview-dot' }), t('previewDone')),
                      h('button', {
                        type: 'button',
                        className: 'dsh-ntf-preview dsh-ntf-kind-attention',
                        title: t('previewAttention'),
                        onClick: () => controller.preview('attention'),
                      }, h('span', { className: 'dsh-ntf-preview-dot' }), t('previewAttention')),
                      h('button', {
                        type: 'button',
                        className: 'dsh-ntf-preview dsh-ntf-kind-error',
                        title: t('previewError'),
                        onClick: () => controller.preview('error'),
                      }, h('span', { className: 'dsh-ntf-preview-dot' }), t('previewError'))))),
                h(SaveBar, {
                  dirty: dirty.appearance,
                  onSave: () => saveGroup(GROUP_KEYS.appearance),
                  onRevert: () => revertGroup(GROUP_KEYS.appearance),
                })),
              // Группа «Поведение»: позиция, длительность, звук; громкость — после включения звука.
              h('section', { className: 'dsh-ntf-group' },
                h('h2', { className: 'dsh-ntf-group-title' }, t('groupBehavior')),
                h('p', { className: 'dsh-ntf-note' }, t('groupBehaviorHint')),
                h('div', { className: 'dsh-ntf-group-body' },
                  h(Row, { title: t('position'), description: t('positionHint') },
                    h(Segmented, {
                      label: t('position'),
                      value: position,
                      onChange: value => edit({ position: value }),
                      options: [
                        { value: 'bottom-right', label: t('positionBottomRight') },
                        { value: 'bottom-left', label: t('positionBottomLeft') },
                        { value: 'top-right', label: t('positionTopRight') },
                        { value: 'top-left', label: t('positionTopLeft') },
                      ],
                    })),
                  h(Row, { title: t('duration'), description: t('durationHint') },
                    h(Segmented, {
                      label: t('duration'),
                      value: duration,
                      onChange: value => edit({ duration: value }),
                      options: [
                        { value: 4000, label: t('duration4') },
                        { value: 6000, label: t('duration6') },
                        { value: 10000, label: t('duration10') },
                        { value: 0, label: t('durationNever') },
                      ],
                    })),
                  h(Row, { title: t('sound'), description: t('soundHint') },
                    h(Switch, {
                      checked: draft.sound === true,
                      label: t('sound'),
                      onChange: value => edit({ sound: value }),
                    })),
                  draft.sound === true
                    ? h(Row, { title: t('volume'), description: t('volumeHint') },
                        h('input', {
                          className: 'dsh-ntf-range',
                          type: 'range',
                          min: 0,
                          max: 200,
                          step: 5,
                          value: Number(draft.volume) || 0,
                          'aria-label': t('volume'),
                          title: t('volumeHint'),
                          onChange: event => edit({ volume: Number(event.target.value) || 0 }),
                        }),
                        h('span', { className: 'dsh-ntf-value' }, `${Number(draft.volume) || 0}%`))
                    : h('p', { className: 'dsh-ntf-note' }, t('volumeOffHint')),
                  h(Row, { title: t('gameMode'), description: t('gameModeHint') },
                    h(Switch, {
                      checked: draft.gameMode === true,
                      label: t('gameMode'),
                      onChange: value => edit({ gameMode: value }),
                    }))),
                h(SaveBar, {
                  dirty: dirty.behavior,
                  onSave: () => saveGroup(GROUP_KEYS.behavior),
                  onRevert: () => revertGroup(GROUP_KEYS.behavior),
                })),
              h('section', { className: 'dsh-ntf-group' },
                h('h2', { className: 'dsh-ntf-group-title' }, t('updateGroup')),
                h('div', { className: 'dsh-ntf-group-body' },
                  h(Row, {
                    title: t('updateCurrent'),
                    description: update.source !== '' ? update.source : undefined,
                  }, h('span', { className: 'dsh-ntf-row-title' }, update.current !== '' ? update.current : '—')),
                  h(Row, {
                    title: t('updateStatus'),
                    description: `${updateStatusText(update)}${update.checkedAt > 0
                      ? ` ${t('updateCheckedAt', { time: formatClock(update.checkedAt) })}`
                      : ''}`,
                  },
                  h('button', {
                    type: 'button',
                    className: 'dsh-ntf-preview',
                    disabled: updateBusy,
                    title: t('updateCheckHint'),
                    onClick: () => {
                      void controller.checkUpdates()
                    },
                  }, t('updateCheck')),
                  update.status === 'available'
                    ? h('button', {
                        type: 'button',
                        className: 'dsh-ntf-action',
                        disabled: updateBusy,
                        title: t('updateInstallHint'),
                        onClick: () => {
                          void controller.installUpdate()
                        },
                      }, t('updateInstall'))
                    : null),
                  h('p', { className: 'dsh-ntf-note' },
                    update.restartRequired ? t('updateRestart') : t('updateHint')))),
              h('section', { className: 'dsh-ntf-group' },
                h('h2', { className: 'dsh-ntf-group-title' }, t('groupPreview')),
                h('div', { className: 'dsh-ntf-group-body' },
                  h(Row, { title: t('nativeTest'), description: t('nativeTestHint') },
                    h('button', {
                      type: 'button',
                      className: 'dsh-ntf-action',
                      disabled: !nativeAvailable,
                      title: t('nativeShowHint'),
                      onClick: () => controller.previewNative(),
                    }, t('nativeShow'))),
                  nativeAvailable ? null : h('p', { className: 'dsh-ntf-note' }, t('nativeUnavailable')))),
            ),
            // «Опасная зона»: очистка истории — внизу, свёрнута, с подтверждением.
            h(Accordion, {
              storageKey: DANGER_OPEN_KEY,
              tone: 'danger',
              title: t('dangerTitle'),
              badge: history.length > 0 ? String(history.length) : '',
            },
              h('p', { className: 'dsh-ntf-note' }, t('dangerHint')),
              h('button', {
                type: 'button',
                className: 'dsh-ntf-save is-danger',
                disabled: history.length === 0,
                title: clearArmed ? t('clearConfirm') : t('clearHint'),
                'aria-label': clearArmed ? t('clearConfirm') : t('clear'),
                onClick: () => {
                  if (clearArmed !== true) {
                    setClearArmed(true)
                    // Подтверждение живёт ограниченное время: случайно
                    // «взведённая» кнопка не должна оставаться опасной.
                    disarmClear()
                    clearTimer.current = setTimeout(() => {
                      clearTimer.current = undefined
                      setClearArmed(false)
                    }, CLEAR_ARMED_MS)
                    return
                  }
                  disarmClear()
                  controller.clearHistory()
                  setClearArmed(false)
                },
              }, clearArmed === true ? t('clearConfirm') : t('clear'))),
        )))
    }

    /** Привести список запусков субагентов от хоста к безопасному виду. */
    function normalizeSubagentRuns(value) {
      if (!Array.isArray(value)) return []
      return value
        .filter(run => run !== null && typeof run === 'object' && typeof run.id === 'string' && run.id !== '')
        .slice(0, 24)
        .map(run => ({
          id: run.id.slice(0, 120),
          name: typeof run.name === 'string' ? run.name.slice(0, 120) : '',
          parentId: typeof run.parentId === 'string' ? run.parentId.slice(0, 120) : '',
          depth: Number.isFinite(run.depth) ? Math.min(8, Math.max(1, Math.floor(run.depth))) : 1,
          status: run.status === 'running' || run.status === 'failed' ? run.status : 'done',
          waiting: run.waiting === true,
          startedAt: Number.isFinite(run.startedAt) ? Math.max(0, Math.floor(run.startedAt)) : 0,
          endedAt: Number.isFinite(run.endedAt) ? Math.max(0, Math.floor(run.endedAt)) : 0,
          durationMs: Number.isFinite(run.durationMs) ? Math.max(0, Math.floor(run.durationMs)) : 0,
          model: typeof run.model === 'string' ? run.model.slice(0, 80) : '',
          provider: typeof run.provider === 'string' ? run.provider.slice(0, 40) : '',
          reason: typeof run.reason === 'string' ? run.reason.slice(0, 40) : '',
          message: typeof run.message === 'string' ? run.message.slice(0, 160) : '',
        }))
    }

    /** Everything the two surfaces share: settings, toast stack, feed and sound. */
    function createController(ctx) {
      const settings = createStore(readSettings())
      const toasts = createStore([])
      const history = createStore(readHistory())
      /** The chat currently shown in the conversation body, or '' on any other view. */
      const activeSession = createStore('')
      /** Whether the native above-all-windows card is available in this Host. */
      const nativeState = createStore(false)
      /** Self-update status mirrored from the Host. */
      const updateState = createStore({
        status: 'idle',
        current: '',
        latest: '',
        checkedAt: 0,
        error: '',
        installError: '',
        restartRequired: false,
        source: '',
      })
      /** Серые плашки единого канала: по одной на source, новые вытесняют старые. */
      const plates = createStore([])
      /** Счётчик субагентов от хоста: сколько работают и сколько завершили. */
      const subagentStats = createStore({ active: 0, completed: 0 })
      /** Последние и текущие запуски субагентов для карточки подробностей. */
      const subagentRuns = createStore([])
      /** Состояние карточки субагентов: открыта ли и развёрнут ли список готовых. */
      const subagentPanel = createStore({ open: false, showDone: false })
      const setSubagentPanel = (patch) => {
        subagentPanel.set({ ...subagentPanel.get(), ...patch })
      }
      const localeTickStore = createStore(0)
      const permissionStore = createStore(
        typeof Notification === 'function' ? Notification.permission : 'unsupported',
      )
      const timers = new Map()
      /** Пауза автоскрытия тоста: uid → набор причин (hover, focus). */
      const paused = new Map()
      /** Сколько миллисекунд осталось тосту до автоскрытия. */
      const remaining = new Map()
      /** Когда запущен текущий таймер автоскрытия тоста. */
      const autoStartedAt = new Map()
      /** Pending-interaction keys already shown by this page. */
      const reminded = new Set()
      const audio = createAudio()
      const feedControl = new AbortController()
      let uid = 0
      let disposed = false
      /** Whether this Host can draw an always-on-top card on this platform. */
      let nativeAvailable = false

      function persistSettings() {
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings.get()))
        } catch {
          // A full or denied storage must not break the toggles.
        }
      }

      /** Отправить настройки в профиль: переживут смену порта и перезапуск. */
      async function pushSettingsToHost() {
        try {
          await fetch(SETTINGS_PATH, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ settings: settings.get() }),
          })
        } catch {
          // Профиль недоступен — остаются локальные настройки.
        }
      }

      /** Забрать настройки из профиля; если там пусто — отдать свои. */
      async function pullSettingsFromHost() {
        try {
          const response = await fetch(SETTINGS_PATH, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: '{}',
          })
          const payload = await response.json()
          if (payload?.ok !== true) return
          if (payload.settings === null || typeof payload.settings !== 'object') {
            await pushSettingsToHost()
            return
          }
          settings.set({ ...settings.get(), ...payload.settings })
        } catch {
          // Нет связи с хостом — работаем на локальных значениях.
        }
      }

      function update(patch) {
        settings.set({ ...settings.get(), ...patch })
        persistSettings()
        // Профиль — основной источник настроек: без отправки на хост смена
        // порта при перезапуске DSH теряла бы выбор пользователя.
        void pushSettingsToHost()
        void syncPresentation()
      }

      function persistHistory(entries) {
        try {
          window.localStorage.setItem(HISTORY_KEY, JSON.stringify(entries))
        } catch {
          // History is a convenience.
        }
      }

      /** The theme palette the Windows companion draws with. */
      function readPalette() {
        const mode = resolvedTheme(settings.get())
        // Системная тема DSH тёмная: для нативной карточки берём тёмную палитру,
        // иначе получается серая плашка с чужого фона.
        if (mode !== 'light') return { ...NATIVE_PALETTES.dark }
        return NATIVE_PALETTES.light
      }

      /** One authenticated call to the control route; null when it did not answer. */
      async function postControl(body) {
        try {
          const response = await fetch(CONTROL_PATH, {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
            signal: feedControl.signal,
          })
          if (!response.ok) return null
          return await response.json()
        } catch {
          return null
        }
      }

      /** Tell the Host how a native card should look; also learns whether it exists. */
      async function syncPresentation() {
        const config = settings.get()
        const result = await postControl({
          type: 'presentation',
          value: {
            enabled: config.notifications === true,
            gameMode: config.gameMode === true,
            corner: pick(config.position, POSITIONS, DEFAULTS.position),
            durationMs: config.duration,
            width: 340,
            maxCards: (() => {
              try {
                const height = typeof window !== 'undefined' && window.screen ? Number(window.screen.availHeight) || 1080 : 1080
                return Math.max(1, Math.min(8, Math.floor((height - 40) / 148)))
              } catch { return 6 }
            })(),
            labels: { open: t('open'), dismiss: t('dismiss') },
            palette: readPalette(),
            fonts: {
              family: NATIVE_FONTS[pick(config.fontFamily, FONT_FAMILIES, DEFAULTS.fontFamily)] ?? 'Segoe UI',
              size: Number.isFinite(config.textSize) ? config.textSize : DEFAULTS.textSize,
              weight: config.fontStyle === 'bold' ? 600 : 400,
              italic: config.fontStyle === 'italic',
            },
          },
        })
        nativeAvailable = result !== null && result.native === true
        nativeState.set(nativeAvailable)
      }

      /** Draw a card above every application; fall back to the held in-app toast. */
      async function showNative(record, options = {}) {
        const info = describe(record)
        /** The page title names this window when Harness runs in a browser tab. */
        const pageTitle = typeof document !== 'undefined' && typeof document.title === 'string'
          ? document.title.trim()
          : ''
        const result = await postControl({
          type: 'native',
          token: `n${record.uid}-${Date.now()}`,
          sessionId: record.sessionId,
          kind: record.kind,
          title: info.title,
          body: info.body,
          meta: info.meta ?? '',
          subtitle: info.meta ?? '',
          muteLabel: t('muteAction'),
          mutedUntil: settings.get().mutedUntil ?? 0,
          muteMinutesLabel: t('muteMinutes'),
          unmuteLabel: t('unmuteAction'),
          elapsedPrefix: t('elapsedPrefix'),
          subagent: record.subagent === true,
          kindLabel: (record.kind === 'error' ? t('kindShortError') : record.kind === 'attention' ? t('kindShortAttention') : t('kindShortDone')),
          kindAccent: (() => { const palette = readPalette(); return palette[record.kind === 'error' ? 'error' : record.kind === 'attention' ? 'attention' : 'done'] })(),
          subagentAccent: '#5AA7FF',
          theme: resolvedTheme(settings.get()),
          windowTitle: pageTitle,
          record: {
            kind: record.kind,
            sessionId: record.sessionId,
            sessionTitle: record.sessionTitle,
            reason: record.reason,
            tool: record.tool,
            question: record.question,
            message: record.message,
            durationMs: record.durationMs,
            at: record.at,
          },
        })
        if (result !== null && result.ok === true) return
        pushToast(record, settings.get(), { unseen: options.unseenFallback !== false })
      }

      /** Show the native card on demand, even while the app is focused. */
      function previewNative() {
        uid += 1
        const record = {
          uid,
          kind: 'attention',
          sessionId: '',
          sessionTitle: t('previewSession'),
          reason: 'approval',
          tool: 'bash',
          question: '',
          message: '',
          durationMs: 0,
          at: Date.now(),
          sticky: false,
        }
        if (nativeState.get() !== true) {
          pushToast(record, settings.get(), { unseen: false })
          return
        }
        void showNative(record, { unseenFallback: false })
      }

      function setTimer(key, fn, ms) {
        clearTimer(key)
        const timer = setTimeout(() => {
          timers.delete(key)
          fn()
        }, ms)
        timers.set(key, timer)
      }

      function clearTimer(key) {
        const timer = timers.get(key)
        if (timer !== undefined) {
          clearTimeout(timer)
          timers.delete(key)
        }
      }

      function clearAllTimers() {
        for (const timer of timers.values()) clearTimeout(timer)
        timers.clear()
        paused.clear()
        remaining.clear()
        autoStartedAt.clear()
      }

      function dismiss(id) {
        const current = toasts.get()
        const target = current.find(item => item.uid === id)
        if (target === undefined || target.leaving) return
        clearTimer(`auto:${id}`)
        paused.delete(id)
        remaining.delete(id)
        autoStartedAt.delete(id)
        toasts.set(current.map(item => (item.uid === id ? { ...item, leaving: true } : item)))
        setTimer(`leave:${id}`, () => {
          toasts.set(toasts.get().filter(item => item.uid !== id))
        }, 200)
      }

      /** Запустить (или перезапустить) автоскрытие тоста через `ms` миллисекунд. */
      function armAutoDismiss(uidValue, ms) {
        clearTimer(`auto:${uidValue}`)
        const left = Math.max(0, Math.round(ms))
        remaining.set(uidValue, left)
        autoStartedAt.delete(uidValue)
        if (!(left > 0)) return
        autoStartedAt.set(uidValue, Date.now())
        setTimer(`auto:${uidValue}`, () => dismiss(uidValue), left)
      }

      /** Пауза автоскрытия, пока на тост наведён курсор или внутри него фокус. */
      function pauseToast(uidValue, reason = 'hover') {
        const key = `auto:${uidValue}`
        if (!timers.has(key)) return
        const reasons = paused.get(uidValue) ?? new Set()
        if (reasons.has(reason)) return
        if (reasons.size === 0) {
          const startedAt = autoStartedAt.get(uidValue)
          const left = remaining.get(uidValue) ?? 0
          const elapsed = startedAt === undefined ? 0 : Date.now() - startedAt
          remaining.set(uidValue, Math.max(0, left - elapsed))
          autoStartedAt.delete(uidValue)
          clearTimer(key)
        }
        reasons.add(reason)
        paused.set(uidValue, reasons)
      }

      /** Продолжить автоскрытие с оставшегося времени, когда курсор и фокус ушли. */
      function resumeToast(uidValue, reason = 'hover') {
        const reasons = paused.get(uidValue)
        if (reasons === undefined) return
        reasons.delete(reason)
        if (reasons.size > 0) return
        paused.delete(uidValue)
        const item = toasts.get().find(entry => entry.uid === uidValue)
        if (item === undefined || item.leaving === true || item.unseen === true) {
          remaining.delete(uidValue)
          return
        }
        const left = remaining.get(uidValue) ?? 0
        if (left > 0) armAutoDismiss(uidValue, left)
        else remaining.delete(uidValue)
      }

      function openSession(sessionId) {
        if (typeof sessionId !== 'string' || sessionId === '') return
        const workspace = ctx.get('uiWorkspace')
        if (workspace === undefined || typeof workspace.openSession !== 'function') return
        try {
          workspace.openSession(sessionId)
        } catch {
          // A closed panel or an archived Session simply does not open.
        }
      }

      function openFromToast(item) {
        if (item === null || typeof item !== 'object') return
        openSession(item.sessionId)
        dismiss(item.uid)
      }

      /** Remember the chat the person is looking at and drop its toasts and cards. */
      function setActiveSession(sessionId) {
        if (typeof sessionId !== 'string' || sessionId === '') return
        if (activeSession.get() === sessionId) return
        activeSession.set(sessionId)
        for (const item of toasts.get()) {
          if (item.sessionId === sessionId && item.leaving !== true) dismiss(item.uid)
        }
        void postControl({ type: 'dismiss', sessionId })
      }

      /** The conversation left the screen (another chat, another panel, or a closed tab). */
      function clearActiveSession(sessionId) {
        if (activeSession.get() !== sessionId) return
        activeSession.set('')
      }

      /** The app window is back: drop toasts for the chat being read, wake the rest. */
      function markWindowActive() {
        const active = activeSession.get()
        if (active !== '') {
          for (const item of toasts.get()) {
            if (item.sessionId === active && item.leaving !== true) dismiss(item.uid)
          }
        }
        const current = toasts.get()
        const woken = []
        const next = current.map(item => {
          if (item.unseen !== true) return item
          const updated = { ...item, unseen: false }
          woken.push(updated)
          return updated
        })
        if (woken.length === 0) return
        toasts.set(next)
        for (const item of woken) schedule(item, settings.get())
      }

      function remember(record) {
        const entry = {
          uid: record.uid,
          kind: record.kind,
          sessionId: record.sessionId,
          sessionTitle: record.sessionTitle,
          reason: record.reason,
          tool: record.tool,
          question: record.question,
          message: record.message,
          durationMs: record.durationMs,
          at: record.at,
        }
        const next = [entry, ...history.get()].slice(0, HISTORY_LIMIT)
        history.set(next)
        persistHistory(next)
      }

      function pushToast(record, config, options = {}) {
        // Одна сессия (и один субагент) — одна плашка: старая исчезает, новая встаёт на её место.
        if (record.sessionId !== '') {
          for (const item of toasts.get()) {
            if (item.sessionId === record.sessionId && item.leaving !== true) dismiss(item.uid)
          }
        }
        const existing = toasts.get().find(item =>
          item.kind === record.kind
          && item.sessionId === record.sessionId
          && item.leaving !== true
          && Date.now() - item.createdAt < 8000)
        if (existing !== undefined) {
          clearTimer(`auto:${existing.uid}`)
          toasts.set(toasts.get().map(item => (item.uid === existing.uid
            ? {
                ...item,
                count: item.count + 1,
                at: record.at,
                durationMs: (item.durationMs || 0) + (record.durationMs || 0),
                message: record.message !== '' ? record.message : item.message,
                question: record.question !== '' ? record.question : item.question,
                tool: record.tool !== '' ? record.tool : item.tool,
                unseen: item.unseen === true || options.unseen === true,
                createdAt: Date.now(),
              }
            : item)))
          const refreshed = toasts.get().find(item => item.uid === existing.uid)
          if (refreshed !== undefined) schedule(refreshed, config)
          return
        }
        // Стек не длиннее трёх: старейшие плашки убираем.
        while (toasts.get().filter(item => item.leaving !== true).length >= 3) {
          const oldest = toasts.get().filter(item => item.leaving !== true)[0]
          if (oldest === undefined) break
          dismiss(oldest.uid)
          break
        }
        const toast = {
          ...record,
          uid: record.uid,
          createdAt: Date.now(),
          duration: record.sticky === true ? 0 : (Number.isFinite(options.duration) ? options.duration : config.duration),
          unseen: options.unseen === true,
          leaving: false,
          count: 1,
        }
        const current = toasts.get()
        const next = [...current, toast].slice(-MAX_VISIBLE)
        for (const dropped of current) {
          if (!next.some(item => item.uid === dropped.uid)) {
            clearTimer(`auto:${dropped.uid}`)
            clearTimer(`leave:${dropped.uid}`)
            paused.delete(dropped.uid)
            remaining.delete(dropped.uid)
            autoStartedAt.delete(dropped.uid)
          }
        }
        toasts.set(next)
        schedule(toast, config)
      }

      function schedule(toast, config) {
        // A toast created while the window was hidden waits for the person to
        // come back instead of expiring unseen.
        if (toast.unseen === true) return
        if (!(toast.duration > 0)) return
        paused.delete(toast.uid)
        armAutoDismiss(toast.uid, toast.duration)
      }

      /** Mirror the Host's self-update status; the release offer comes as a push plate. */
      function applyUpdateState(next) {
        if (next === null || typeof next !== 'object') return undefined
        const state = {
          status: typeof next.status === 'string' ? next.status : 'idle',
          current: typeof next.current === 'string' ? next.current : '',
          latest: typeof next.latest === 'string' ? next.latest : '',
          checkedAt: Number.isFinite(next.checkedAt) ? next.checkedAt : 0,
          error: typeof next.error === 'string' ? next.error : '',
          installError: typeof next.installError === 'string' ? next.installError : '',
          restartRequired: next.restartRequired === true,
          source: typeof next.source === 'string' ? next.source : '',
        }
        updateState.set(state)
        return state
      }

      // --- единый канал уведомлений ---------------------------------------
      // Чужие плагины присылают уведомления на публичный маршрут хоста, хост
      // кладёт их в ленту, а страница рисует серую плашку: одна на source.
      // Плашки не зависят от настроек тостов — это отдельный канал.

      /** Привести запись ленты к плашке; невалидная запись молча отбрасывается. */
      function pushPlate(item) {
        const source = typeof item.source === 'string' ? item.source.trim().slice(0, 64) : ''
        const title = typeof item.title === 'string' ? item.title.trim().slice(0, 160) : ''
        if (source === '' || title === '') return false
        const tone = PUSH_TONES.includes(item.tone) ? item.tone : 'info'
        const message = typeof item.message === 'string' ? item.message.trim().slice(0, 600) : ''
        const actions = Array.isArray(item.actions)
          ? item.actions
            .filter(action => action !== null && typeof action === 'object' && action.type === 'reload')
            .slice(0, 3)
            .map(action => ({
              id: typeof action.id === 'string' && action.id !== '' ? action.id : 'reload',
              label: typeof action.label === 'string' ? action.label.slice(0, 48) : '',
              type: 'reload',
            }))
          : []
        const plate = {
          source,
          tone,
          title,
          message,
          actions,
          at: Number.isFinite(item.at) ? item.at : Date.now(),
        }
        // Не более одной плашки на source: новое уведомление заменяет старое.
        const next = plates.get().filter(entry => entry.source !== source)
        next.push(plate)
        plates.set(next.slice(-MAX_PLATES))
        return true
      }

      /** Закрыть плашку источника. */
      function dismissPlate(source) {
        plates.set(plates.get().filter(plate => plate.source !== source))
      }

      /** Действие «Перезагрузить»: единственное, что поддерживает канал. */
      function reloadPage() {
        try {
          window.location.reload()
        } catch {
          // Перезагрузка недоступна (например, в тестовом окружении).
        }
      }

      /** Read the current self-update status without asking GitHub. */
      async function refreshUpdate() {
        const result = await postControl({ type: 'update/state' })
        if (result !== null && result.ok === true) applyUpdateState(result.state)
      }

      /** «Обновить» в шапке: перечитать настройки, историю и состояние обновления. */
      async function refreshPage() {
        await pullSettingsFromHost()
        history.set(readHistory())
        await refreshUpdate()
        void syncPresentation()
      }

      /** Ask the Host to compare the installed package with GitHub. */
      async function checkUpdates() {
        updateState.set({ ...updateState.get(), status: 'checking', error: '', installError: '' })
        const result = await postControl({ type: 'update/check' })
        if (result !== null && result.ok === true) {
          applyUpdateState(result.state)
          return
        }
        updateState.set({
          ...updateState.get(),
          status: 'error',
          error: t('updateControlFailed'),
          checkedAt: Date.now(),
        })
      }

      /** Download and install the offered release; a restart applies it. */
      async function installUpdate() {
        if (updateState.get().status === 'installing') return
        updateState.set({ ...updateState.get(), status: 'installing', installError: '' })
        const result = await postControl({ type: 'update/install' })
        if (result === null || result.ok !== true) {
          updateState.set({ ...updateState.get(), status: 'available', installError: t('updateControlFailed') })
          return
        }
        // Установка завершена; плашку «Перезагрузить» публикует хост тем же
        // каналом уведомлений, поэтому свой тост здесь больше не нужен.
        applyUpdateState(result.state)
      }

      function systemNotify(record) {
        if (typeof Notification !== 'function' || Notification.permission !== 'granted') return
        const focused = typeof document !== 'undefined' && document.hasFocus()
        if (focused) return
        try {
          const info = describe(record)
          const notice = new Notification(info.title, {
            body: `${info.body}${record.sessionTitle === '' ? '' : ` — ${record.sessionTitle}`}`,
            silent: true,
            tag: `dsh-notify:${record.sessionId}:${record.kind}`,
          })
          notice.onclick = () => {
            try {
              window.focus()
            } catch {
              // Focus is a hint.
            }
            openSession(record.sessionId)
            notice.close()
          }
        } catch {
          // A refused system notification is not an error worth showing.
        }
      }

      function ingest(item, options = {}) {
        if (disposed || item === null || typeof item !== 'object') return
        // Уведомление от другого плагина — серая плашка, а не тост.
        if (item.kind === 'push') {
          pushPlate(item)
          return
        }
        // Записи ленты старого образца об обновлении: обновления теперь идут
        // тем же каналом, поэтому не превращаем их в «задачу завершена».
        if (item.kind === 'update' || item.kind === 'update-installed' || item.kind === 'update-done') return
        // Хост сообщил новое состояние счётчика субагентов — это не плашка.
        if (item.kind === 'subagents') {
          subagentStats.set({
            active: Number.isFinite(item.active) ? Math.max(0, Math.floor(item.active)) : 0,
            completed: Number.isFinite(item.completed)
              ? Math.max(0, Math.floor(item.completed))
              : Math.max(0, subagentStats.get().completed),
          })
          if (Array.isArray(item.runs)) subagentRuns.set(normalizeSubagentRuns(item.runs))
          return
        }
        // The companion reported that "open" was pressed on a native card.
        if (item.kind === 'action') {
          if (item.action === 'mute') {
            muteSound(15)
            return
          }
          if (item.action === 'unmute') {
            muteSound(0)
            return
          }
          if (item.action === 'open' && typeof item.sessionId === 'string' && item.sessionId !== '') {
            // The Windows companion already raised the target window; focusing
            // from here would let another connected client (a browser tab of
            // the same Host) pull its own window in front of the app.
            openSession(item.sessionId)
            for (const toast of toasts.get()) {
              if (toast.sessionId === item.sessionId && toast.leaving !== true) dismiss(toast.uid)
            }
          }
          return
        }
        const key = typeof item.key === 'string' ? item.key : ''
        if (key !== '') {
          if (reminded.has(key)) return
          reminded.add(key)
        }
        const force = options.force === true
        const kind = item.kind === 'done' || item.kind === 'attention' || item.kind === 'error' ? item.kind : 'done'
        uid += 1
        const record = {
          uid,
          kind,
          sessionId: typeof item.sessionId === 'string' ? item.sessionId : '',
          sessionTitle: typeof item.sessionTitle === 'string' ? item.sessionTitle : '',
          reason: typeof item.reason === 'string' ? item.reason : '',
          tool: typeof item.tool === 'string' ? item.tool : '',
          question: typeof item.question === 'string' ? item.question : '',
          message: typeof item.message === 'string' ? item.message : '',
          durationMs: Number.isFinite(item.durationMs) ? item.durationMs : 0,
          at: Number.isFinite(item.at) ? item.at : Date.now(),
          sticky: item.sticky === true || item.reminder === true,
          subagent: item.subagent === true,
          agentTitle: typeof item.agentTitle === 'string' ? item.agentTitle : '',
          parentTitle: typeof item.parentTitle === 'string' ? item.parentTitle : '',
          parentSessionId: typeof item.parentSessionId === 'string' ? item.parentSessionId : '',
        }
        remember(record)
        const config = settings.get()
        const focused = typeof document !== 'undefined' && document.hasFocus()
        const visible = typeof document === 'undefined' || document.visibilityState !== 'hidden'
        const windowActive = focused && visible
        // The person may be reading exactly this chat: a toast would cover the
        // answer they are watching, so only the sound reports it.
        const watchingThisChat = windowActive && record.sessionId !== '' && activeSession.get() === record.sessionId
        if (config.sound === true && Date.now() >= (config.mutedUntil ?? 0)) audio.play(kind, config.volume / 100)
        // Завершение субагента: по умолчанию плашку в открытом родительском чате
        // не показываем — работа и так видна в теле сессии, звук остаётся.
        // Настройка «Тосты о субагентах в открытом чате» снимает подавление.
        const inParentChat = windowActive
          && record.subagent === true
          && record.parentSessionId !== ''
          && activeSession.get() === record.parentSessionId
        const showToast = !(inParentChat && config.subagentInChat !== true)
          && (force === true || (config.notifications === true && config.gameMode !== true))
        // While the app window is not the one in front, a Windows companion card
        // floats above every other application; the in-app toast would be hidden.
        const useNative = showToast
          && !windowActive
          && force !== true
          && item.nativeFallback !== true
          && nativeAvailable === true
          && config.gameMode !== true
        if (showToast) {
          // A finished or failed turn means the waiting action is over: retire its
          // sticky reminder instead of leaving it on screen.
          if (kind !== 'attention' && record.sessionId !== '') {
            for (const item of toasts.get()) {
              if (item.sticky === true && item.leaving !== true && item.sessionId === record.sessionId) {
                dismiss(item.uid)
              }
            }
          }
          if (useNative) void showNative(record)
          else pushToast(record, config, { unseen: !windowActive && force !== true })
        }
        if (config.system === true && config.gameMode !== true && !windowActive && !useNative) systemNotify(record)
      }

      /** Interactions the Host reports as still waiting; `ingest` owns the once-per-key rule. */
      function ingestPending(item) {
        if (item === null || typeof item !== 'object') return
        ingest(item)
      }

      function preview(kind) {
        const at = Date.now()
        if (kind === 'done') {
          ingest({ kind: 'done', sessionTitle: t('previewSession'), durationMs: 124000, at }, { force: true })
          return
        }
        if (kind === 'attention') {
          ingest({ kind: 'attention', sessionTitle: t('previewSession'), reason: 'approval', tool: 'bash', at }, { force: true })
          return
        }
        ingest({ kind: 'error', sessionTitle: t('previewSession'), reason: 'turn-error', message: t('previewErrorText'), at }, { force: true })
      }

      function clearHistory() {
        history.set([])
        persistHistory([])
      }

      /** Временно выключить звук, не трогая сами уведомления. */
      function muteSound(minutes = 15) {
        update({ mutedUntil: minutes > 0 ? Date.now() + minutes * 60 * 1000 : 0 })
      }

      function requestPermission() {
        if (typeof Notification !== 'function') return
        try {
          void Notification.requestPermission().then(result => {
            permissionStore.set(result)
            if (result !== 'granted') update({ system: false })
          }).catch(() => {})
        } catch {
          // Older implementations only accept a callback; nothing to do.
        }
      }

      function sleep(ms) {
        return new Promise(resolve => {
          let timer
          const done = () => {
            if (timer !== undefined) clearTimeout(timer)
            feedControl.signal.removeEventListener('abort', done)
            resolve()
          }
          timer = setTimeout(done, ms)
          if (feedControl.signal.aborted) {
            done()
            return
          }
          feedControl.signal.addEventListener('abort', done, { once: true })
        })
      }

      async function runFeed() {
        let cursor = null
        let epoch
        let failures = 0
        while (!disposed) {
          try {
            const url = cursor === null ? FEED_PATH : `${FEED_PATH}?cursor=${cursor}&hold=1`
            const response = await fetch(url, {
              credentials: 'same-origin',
              cache: 'no-store',
              signal: feedControl.signal,
            })
            if (disposed) return
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            const payload = await response.json()
            if (disposed) return
            if (payload === null || typeof payload !== 'object') throw new Error('unexpected payload')
            // Another Host generation owns a fresh, short sequence: start over from
            // its baseline so the interactions it still waits on are delivered.
            const payloadEpoch = typeof payload.epoch === 'string' ? payload.epoch : undefined
            if (payloadEpoch !== undefined) {
              if (epoch !== undefined && epoch !== payloadEpoch) {
                epoch = payloadEpoch
                cursor = null
                continue
              }
              epoch = payloadEpoch
            }
            if (typeof payload.cursor === 'number' && Number.isFinite(payload.cursor)) cursor = payload.cursor
            // A restarted Host resets the sequence; re-open with a baseline so the
            // still-waiting interactions it reports are delivered again.
            if (payload.reset === true) cursor = null
            if (Array.isArray(payload.items)) {
              for (const item of payload.items) ingest(item)
            }
            if (Array.isArray(payload.pending)) {
              for (const item of payload.pending) ingestPending(item)
            }
            // Снимок субагентов — самый свежий: применяем его после элементов
            // ленты, чтобы старые записи не перетёрли актуальные запуски.
            if (payload.subagents !== null && typeof payload.subagents === 'object') {
              subagentStats.set({
                active: Number.isFinite(payload.subagents.active) ? Math.max(0, Math.floor(payload.subagents.active)) : 0,
                completed: Number.isFinite(payload.subagents.completed)
                  ? Math.max(0, Math.floor(payload.subagents.completed))
                  : Math.max(0, subagentStats.get().completed),
              })
              if (Array.isArray(payload.subagents.runs)) subagentRuns.set(normalizeSubagentRuns(payload.subagents.runs))
            }
            failures = 0
          } catch {
            if (disposed || feedControl.signal.aborted) return
            failures += 1
            await sleep(Math.min(15000, 800 * 2 ** Math.min(failures, 4)))
          }
        }
      }

      function dispose() {
        if (disposed) return
        disposed = true
        clearAllTimers()
        feedControl.abort()
        audio.dispose()
      }

      return {
        settings,
        toasts,
        plates,
        history,
        subagentStats,
        subagentRuns,
        subagentPanel,
        setSubagentPanel,
        localeTick: localeTickStore,
        permission: permissionStore,
        nativeState,
        update,
        updateState,
        checkUpdates,
        installUpdate,
        refreshUpdate,
        refreshPage,
        dismiss,
        pauseToast,
        resumeToast,
        dismissPlate,
        reloadPage,
        openFromToast,
        setActiveSession,
        clearActiveSession,
        markWindowActive,
        syncPresentation,
        preview,
        muteSound,
        previewNative,
        clearHistory,
        requestPermission,
        ingest,
        start: () => {
          // Сообщаем host, что клиент загрузился: запись попадёт в журнал.
    void fetch('/api/dsh-notify/control', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-start' }),
    }).catch(() => {})
    void pullSettingsFromHost()
          void syncPresentation()
          // The Host may have discovered a release before this page connected.
          void refreshUpdate()
          // A slow Host boot can miss the first sync; retry once, quietly.
          setTimeout(() => {
            if (!disposed) void syncPresentation()
          }, 3000)
          void runFeed()
        },
        dispose,
        audio,
      }
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        boundTranslate = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, 'ru', DICT.ru), 'notify: ru dictionary')
        ctx.effect(() => ctx.locale.register(NS, 'en', DICT.en), 'notify: en dictionary')

        // При горячей перезагрузке старый экземпляр продолжает опрашивать ленту
        // в свой store, а плашки рисует новый — поэтому гасим предыдущий.
        try {
          const previous = window.__dshNotifyController
          if (previous !== undefined && typeof previous.dispose === 'function') previous.dispose()
        } catch {
          // предыдущего экземпляра нет
        }
        const controller = createController(ctx)
        try {
          window.__dshNotifyController = controller
        } catch {
          // окно недоступно
        }
        ctx.effect(() => () => {
          controller.dispose()
          try {
            if (window.__dshNotifyController === controller) delete window.__dshNotifyController
          } catch {
            // окно недоступно
          }
        }, 'notify: controller')
        ctx.effect(() => ctx.locale.subscribe(() => {
          const store = controller.localeTick
          store.set(store.get() + 1)
          void controller.syncPresentation()
        }), 'notify: locale redraw')

        ctx.effect(() => {
          const off = ctx.on('theme/change', () => {
            void controller.syncPresentation()
          })
          return () => off()
        }, 'notify: theme presentation')

        ctx.effect(() => {
          const off = ctx.on('connection/reset', () => {
            void controller.syncPresentation()
          })
          return () => off()
        }, 'notify: connection presentation')

        // Browsers only start an audio context from a gesture; the first click or
        // key press anywhere in the app is enough to make later cues audible.
        ctx.effect(() => {
          const unlock = () => controller.audio.ensure()
          window.addEventListener('pointerdown', unlock, { passive: true })
          window.addEventListener('keydown', unlock)
          return () => {
            window.removeEventListener('pointerdown', unlock)
            window.removeEventListener('keydown', unlock)
          }
        }, 'notify: audio unlock')

        // Toasts created while the window was hidden wait for the person to return.
        ctx.effect(() => {
          const onFocus = () => controller.markWindowActive()
          const onVisibility = () => {
            if (document.visibilityState === 'visible') controller.markWindowActive()
          }
          window.addEventListener('focus', onFocus)
          document.addEventListener('visibilitychange', onVisibility)
          return () => {
            window.removeEventListener('focus', onFocus)
            document.removeEventListener('visibilitychange', onVisibility)
          }
        }, 'notify: window presence')

        controller.start()

        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'notify.session-tracker',
          order: 60,
        }, function NotifySessionTracker(props) {
          return h(SessionTracker, { ...props, controller })
        }))

        // Чип субагентов по умолчанию живёт в строке статистики под полем
        // ввода: там его место выделено вёрсткой, и он ничего не перекрывает.
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'notify.subagent-chip',
          order: 62,
        }, function NotifySubagentChip(props) {
          return h(SubagentChip, { ...props, controller, place: 'dock' })
        }))

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'notify.toasts',
          order: 40,
        }, function NotifyToastLayer(props) {
          return h(ToastLayer, { ...props, controller })
        }))

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'notifications',
          order: 18,
          label: () => t('sectionTitle'),
        }, function NotifySettingsPage(props) {
          return h(SettingsPage, { ...props, controller })
        }))

        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: 'notifications',
          order: 18,
        }, function NotifySettingsIcon(props) {
          return h(Icon, { kind: 'attention', size: Number(props.size) || 16 })
        }))

        // Собственная main-панель: клик в левой панели показывает только
        // настройки уведомлений — тот же компонент, что и в «Настройках».
        // Никаких блоков плагин-менеджера («Описание», «Источник», «Версия»).
        try {
          ctx.slots.inject('main', () => ctx.slots.register({
            name: 'main',
            key: PANEL_ID,
            locale: NS,
          }, function NotifyPanelPage(props) {
            return h(SettingsPage, { ...props, controller })
          }))
        } catch (error) {
          console.error('[dsh-notify] панель недоступна:', error)
        }

        // Секция на странице «Плагины» (п.13.7 гайда): та же страница настроек
        // уведомлений — плагин виден в карточке, а не только в левой панели.
        try {
          ctx.slots.inject('plugins.detail.section', () => ctx.slots.register({
            name: 'plugins.detail.section',
            id: 'dsh-notify-detail',
            order: 46,
            locale: NS,
          }, function NotifyDetailSection(props) {
            const subject = props?.subject
            const packageName =
              subject?.kind === 'bundle' && typeof subject?.pkg?.name === 'string'
                ? subject.pkg.name
                : typeof subject?.id === 'string'
                  ? subject.id
                  : ''
            if (packageName !== 'dsh-notify') return null
            return h(SettingsPage, { ...props, controller, embedded: true })
          }))
        } catch (error) {
          console.error('[dsh-notify] секция страницы плагина недоступна:', error)
        }

        // Строка левой панели: main-панель живёт всегда, а строка — только пока
        // панель закреплена в общем состоянии dsh-polish. Регистрация
        // динамическая, снятие — через disposer по событию.
        let disposePanelRow = null
        const unregisterPanelRow = () => {
          const dispose = disposePanelRow
          disposePanelRow = null
          if (typeof dispose !== 'function') return
          try {
            dispose()
          } catch (error) {
            console.error('[dsh-notify] не удалось снять строку левой панели:', error)
          }
        }
        const registerPanelRow = () => {
          if (disposePanelRow !== null) return
          try {
            const dispose = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: PANEL_ORDER,
              label: () => t('sectionTitle'),
              locale: NS,
            }, NotifyPanelIcon))
            disposePanelRow = typeof dispose === 'function' ? dispose : () => {}
          } catch (error) {
            // Хост без слота строк оставляет панель доступной через «Плагины».
            console.error('[dsh-notify] строка левой панели недоступна:', error)
          }
        }
        const syncPanelRow = () => {
          if (isPanelPinned()) registerPanelRow()
          else unregisterPanelRow()
        }
        syncPanelRow()

        // dsh-polish шлёт событие после каждого изменения видимости/закрепления.
        const onPanelsChanged = () => syncPanelRow()
        window.addEventListener(PANELS_CHANGED_EVENT, onPanelsChanged)
        ctx.effect(() => () => {
          window.removeEventListener(PANELS_CHANGED_EVENT, onPanelsChanged)
          unregisterPanelRow()
        }, 'notify: panel row')
      },
    }
  },
})
