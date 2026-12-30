import { type ComponentType, useEffect, useEffectEvent, useRef, useState, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  AtSign,
  Coffee,
  Download,
  Ellipsis,
  Image,
  Focus,
  Info,
  NotebookPen,
  Grid2X2,
  GripVertical,
  Copy,
  Layers,
  Plus,
  Trash2,
  LayoutTemplate,
  Link2,
  MonitorDown,
  Palette,
  Printer,
  Redo2,
  RefreshCw,
  RotateCcw,
  Target,
  Undo2,
  Upload,
  X,
  type LucideIcon,
  type LucideProps,
} from 'lucide-react'
import { toBlob, toPng } from 'html-to-image'
import {
  CENTER_CELL,
  applyTextEdit,
  boardHasContent,
  cellsEqual,
  createInitialCells,
  getProgress,
  hasText,
  isDetailCell,
  isRecord,
  isSyncedTitleCell,
  moveCell,
  normalizeCells,
  toggleCellDone,
  type BoardCell,
} from './board'
import {
  MAX_BOARDS,
  MAX_BOARD_NAME_LENGTH,
  anyBoardHasContent,
  boardAfterDelete,
  boardsFromBackup,
  buildBackup,
  cleanBoardName,
  createBoard,
  getCurrentBoard,
  loadAppData,
  nextDefaultName,
  parseBackupFile,
  replaceBoards,
  saveBoard,
  saveIndex,
  withCells,
  type AppData,
  type BoardRecord,
  type ParsedBackup,
  type SaveResult,
  type StorageLike,
} from './boards'
import {
  canRedo,
  canUndo,
  createHistory,
  dropUnchangedEntry,
  pushHistory,
  redoHistory,
  undoHistory,
  type History,
} from './history'
import { detectLanguage, getTranslation, isLanguage, type Language } from './i18n'
import { SAMPLE_IDS, getSampleInfo, loadSampleCells, type SampleId } from './samples'
import { usePwa } from './pwa'
import {
  MIGRATE_HASH_PREFIX,
  NEW_HOST,
  decodeMigration,
  encodeMigration,
  forwardUrl,
  isOldHost,
  isStandaloneApp,
  MOVED_KEY,
  movedFingerprint,
  shouldForwardFromOldHost,
  splitForwardHash,
  withoutExistingBoards,
} from './migrate'
import {
  THEME_CHOICES,
  baseThemeOf,
  themeChoiceOf,
  themeFieldsOf,
  themeStyleOf,
  type ThemeChoice,
} from './theme'
import {
  getBlockIndex,
  getCellIndex,
  getCellNumber,
  getNeighborCell,
  isArrowKey,
  shouldLeaveCell,
} from './keyboard'
import {
  OUTER_BLOCKS,
  getActionCells,
  getAutoScrollDelta,
  hasMovedEnough,
} from './drag'
import { buildPrintBlocks, getPrintTextSize, type PrintMode } from './print'
import { InstagramIcon } from './social'
import {
  SHARE_FORMATS,
  createShareImage,
  readShareColors,
  type ShareFormat,
} from './share'
import { createSnapshot, getBlockProgress, localDateKey, recordSnapshot } from './progress'
import { BlockMeter, BlockProgressList, ProgressHistoryChart } from './ProgressPanels'
import './App.css'
import './minimal.css'

// 보드는 여러 개(#10)를 ninegrid-boards-v2 / ninegrid-board-v2:<id> 키에 저장한다. (src/boards.ts)
// 백업 알림 상태는 보드 데이터와 분리해 별도 키에 저장한다. (#4)
type SocialLabelKey = 'footerBlog' | 'footerInstagram' | 'footerThreads'

// 베리퀘스트 채널 주소 (그로스 팀 운영 채널, #48)
const SOCIAL_LINKS: {
  key: SocialLabelKey
  href: string
  Icon: ComponentType<LucideProps>
}[] = [
  { key: 'footerBlog', href: 'https://blog.naver.com/veriquest', Icon: NotebookPen },
  { key: 'footerInstagram', href: 'https://www.instagram.com/veriquest.official/', Icon: InstagramIcon },
  { key: 'footerThreads', href: 'https://www.threads.com/@veriquest.official', Icon: AtSign },
]

const BACKUP_META_KEY = 'ninegrid-backup-meta-v1'
const REMINDER_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000
const CLOCK_TICK_MS = 60 * 60 * 1000
const CENTER_GOAL_HINT_INDEX: Record<number, number> = {
  30: 0,
  31: 1,
  32: 2,
  39: 3,
  41: 4,
  48: 5,
  49: 6,
  50: 7,
}
// 칸 입력을 한 번의 Undo 기록으로 묶는 시간. 마지막 입력 후 이 시간이 지나거나
// 입력창을 벗어나면 묶음을 끝낸다. (#5)
const TEXT_EDIT_IDLE_MS = 1000
const IS_APPLE_PLATFORM =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform)
const UNDO_SHORTCUT = IS_APPLE_PLATFORM ? '⌘Z' : 'Ctrl+Z'
const REDO_SHORTCUT = IS_APPLE_PLATFORM ? '⇧⌘Z' : 'Ctrl+Y'
// 실천 칸에서 완료 체크를 바꾸는 단축키 (#9)
const CHECK_SHORTCUT = IS_APPLE_PLATFORM ? '⌘Enter' : 'Ctrl+Enter'
// 실천 칸에서 '다른 칸으로 이동' 창을 여는 단축키 (#13)
const MOVE_SHORTCUT = IS_APPLE_PLATFORM ? '⌥M' : 'Alt+M'
// 블록마다 Tab으로 처음 들어가는 칸. 처음에는 블록 가운데(중심 목표, 블록 제목)다. (#9)
const INITIAL_ACTIVE_CELLS = Array.from({ length: 9 }, (_, block) => getCellIndex(block, 4))
const EMPTY_HISTORY = createHistory<BoardCell[]>()
type BackupMeta = {
  // 마지막으로 JSON 백업(또는 복원)한 시각 (ms)
  lastBackupAt: number | null
  // 백업 이후 처음 보드를 수정한 시각 (ms). 백업하지 않은 변경이 없으면 null
  dirtySince: number | null
  // "나중에"를 누른 경우 배너를 다시 띄울 시각 (ms)
  snoozedUntil: number | null
  // "다시 보지 않기"로 배너를 끈 경우 true (버튼의 점 표시는 유지)
  remindersOff: boolean
  // "이 브라우저에만 저장돼요" 첫 안내를 확인했는지
  storageNoticeSeen: boolean
}

// 입력창에 포커스가 있으면 Ctrl/Cmd+Z를 브라우저 기본 Undo(입력 중인 글자 되돌리기)에 맡긴다.
function isTextEntryTarget(target: EventTarget | null) {
  if (target instanceof HTMLTextAreaElement) {
    return true
  }
  if (target instanceof HTMLInputElement) {
    return !['button', 'checkbox', 'file', 'radio', 'reset', 'submit'].includes(target.type)
  }
  return target instanceof HTMLElement && target.isContentEditable
}

// 실천 칸 드래그 상태 (#13). 렌더링에 필요한 값만 state로 두고, 포인터 좌표는 ref에 둔다.
type DragState = {
  from: number
  // 지금 포인터 아래에 있는 실천 칸 (없으면 null)
  target: number | null
}

type DragPointer = {
  pointerId: number
  from: number
  startX: number
  startY: number
  x: number
  y: number
  started: boolean
}

// 휴대폰·태블릿에서 파일 공유(Web Share)를 쓸 수 있으면 이미지를 다운로드 대신 공유 창으로 보낸다.
const isMobileOrTablet =
  typeof navigator !== 'undefined' &&
  (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
const canShareFiles =
  isMobileOrTablet &&
  typeof navigator.canShare === 'function' &&
  typeof navigator.share === 'function'

type MoreActionKey =
  | 'png'
  | 'print'
  | 'backup'
  | 'restore'
  | 'theme'
  | 'install'
  | 'samples'
  | 'reset'

type Notice = {
  message: string
  kind: 'success' | 'error'
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value))
}

function isBackupMeta(value: unknown): value is BackupMeta {
  return (
    isRecord(value) &&
    isNullableNumber(value.lastBackupAt) &&
    isNullableNumber(value.dirtySince) &&
    isNullableNumber(value.snoozedUntil) &&
    typeof value.remindersOff === 'boolean' &&
    typeof value.storageNoticeSeen === 'boolean'
  )
}

// localStorage에 접근할 수 없는 환경(일부 사생활 보호 모드 등)에서는 메모리에만 두고 쓴다.
function getStorage(): StorageLike {
  try {
    return window.localStorage
  } catch {
    const memory = new Map<string, string>()
    return {
      getItem: (key) => memory.get(key) ?? null,
      setItem: (key, value) => {
        memory.set(key, value)
      },
      removeItem: (key) => {
        memory.delete(key)
      },
    }
  }
}

const storage = getStorage()

function saveBackupMeta(meta: BackupMeta) {
  try {
    storage.setItem(BACKUP_META_KEY, JSON.stringify(meta))
  } catch {
    // 알림 상태 저장 실패는 보드 사용에 영향이 없으므로 무시한다.
  }
}

// 백업 알림 상태를 읽는다. 이 기능 이전부터 쓰던 사용자는 키가 없으므로,
// 보드에 내용이 있으면 "아직 백업한 적 없음 + 지금부터 변경 있음"으로 시작한다.
function readBackupMeta(hasContent: boolean): BackupMeta {
  try {
    const saved = storage.getItem(BACKUP_META_KEY)
    if (saved !== null) {
      const parsed: unknown = JSON.parse(saved)
      if (isBackupMeta(parsed)) {
        return parsed
      }
    }
  } catch {
    // 읽기 실패 시 아래 기본값을 쓴다.
  }

  const meta: BackupMeta = {
    lastBackupAt: null,
    dirtySince: hasContent ? Date.now() : null,
    snoozedUntil: null,
    remindersOff: false,
    storageNoticeSeen: false,
  }
  saveBackupMeta(meta)
  return meta
}

// 옛 주소에서 이사할 때 남긴 보드 지문 (#61)
function readMovedFingerprint() {
  try {
    return storage.getItem(MOVED_KEY)
  } catch {
    return null
  }
}

// 저장된 보드 목록을 읽는다. 이전 버전(단일 보드)의 데이터는 첫 번째 보드로 옮긴다. (#10)
function readInitialState(): { data: AppData; notice: Notice | null } {
  const detected = detectLanguage()
  const { data, problem } = loadAppData(
    storage,
    detected,
    getTranslation(detected).defaultBoardName,
  )
  const t = getTranslation(data.language)
  const message =
    problem === 'invalid'
      ? t.invalidStorage
      : problem === 'read'
        ? t.readStorageError
        : problem === 'save'
          ? t.saveError
          : null

  return { data, notice: message === null ? null : { message, kind: 'error' } }
}

// 파일 이름에 붙일 오늘 날짜 (YYYY-MM-DD, 사용자 기기 시간 기준)
const todayStamp = () => localDateKey()

function getBlockTitle(cells: BoardCell[], blockIndex: number, language: Language) {
  const t = getTranslation(language)
  if (blockIndex === 4) {
    return t.centerGoal
  }

  const centerIndex =
    (Math.floor(blockIndex / 3) * 3 + 1) * 9 +
    (blockIndex % 3) * 3 +
    1
  return cells[centerIndex].text.trim() || t.areaName(blockIndex + 1)
}

function App() {
  const [initialState] = useState(readInitialState)
  const [appData, setAppData] = useState(initialState.data)
  const { boards, theme, colorTheme, language } = appData
  const themeChoice = themeChoiceOf(theme, colorTheme)
  const currentBoard = getCurrentBoard(appData)
  const cells = currentBoard.cells
  const t = getTranslation(language)
  const [notice, setNotice] = useState<Notice | null>(initialState.notice)
  const [focusMode, setFocusMode] = useState(false)
  const [selectedBlock, setSelectedBlock] = useState(4)
  const importInput = useRef<HTMLInputElement>(null)
  const boardFrame = useRef<HTMLDivElement>(null)
  const [isExportingPng, setIsExportingPng] = useState(false)
  const [backupMeta, setBackupMeta] = useState(() =>
    readBackupMeta(anyBoardHasContent(initialState.data.boards)),
  )
  const [now, setNow] = useState(() => Date.now())
  // 옛 주소(workers.dev)로 열었는지 (#53)
  const [onOldHost] = useState(() => isOldHost(window.location.hostname))
  const [isMoving, setIsMoving] = useState(false)
  // 옛 주소에서 설치한 앱으로 새 주소에 들어왔는지 (#61). 새 주소에서 다시 설치하라고 안내한다.
  const [fromOldApp, setFromOldApp] = useState(
    () => !isOldHost(window.location.hostname) && splitForwardHash(window.location.hash).fromOldApp,
  )
  // 보드(cells) 히스토리. 보드마다 따로 두고(#10), 메모리에만 두고 저장하지 않는다. (#5)
  const [histories, setHistories] = useState<Record<string, History<BoardCell[]>>>({})
  const history = histories[currentBoard.id] ?? EMPTY_HISTORY
  // 지금 하나의 기록으로 묶고 있는 입력 칸의 인덱스 (없으면 null)
  const textEditSession = useRef<number | null>(null)
  const textEditTimer = useRef<number | null>(null)
  const latestCells = useRef(cells)
  const stepHistoryRef = useRef<(direction: 'undo' | 'redo') => void>(() => {})
  // 예시 보드 선택/덮어쓰기 확인 대화상자 (#7)
  const sampleDialog = useRef<HTMLDialogElement>(null)
  const [selectedSample, setSelectedSample] = useState<SampleId>(SAMPLE_IDS[0])
  // 보드 목록 대화상자 (#10)
  const boardsDialog = useRef<HTMLDialogElement>(null)
  const boardNameInput = useRef<HTMLInputElement>(null)
  // 이름 칸에 입력 중인 값. 확정(Enter, 포커스 이동)하기 전에는 보드 이름을 바꾸지 않는다.
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  // 대화상자 안에서 스크린 리더에 읽어 줄 안내 (대화상자 밖의 알림 영역은 모달이 열려 있으면 읽히지 않을 수 있다)
  const [boardsMessage, setBoardsMessage] = useState('')
  // 렌더링 뒤 포커스를 옮길 대화상자 안의 대상
  const pendingBoardsFocus = useRef<'name' | string | null>(null)
  // 좁은 화면(760px 이하)의 더보기 메뉴
  const [moreOpen, setMoreOpen] = useState(false)
  const moreMenu = useRef<HTMLDivElement>(null)
  const moreButton = useRef<HTMLButtonElement>(null)
  // 인쇄 / PDF 저장 대화상자 (#12)
  const printDialog = useRef<HTMLDialogElement>(null)
  const themeDialog = useRef<HTMLDialogElement>(null)
  const [printMode, setPrintMode] = useState<PrintMode>('current')
  // 이미지 저장 대화상자 (#44): SNS용 형식 3가지 + 화면 그대로
  const imageDialog = useRef<HTMLDialogElement>(null)
  const [imageFormat, setImageFormat] = useState<ShareFormat | 'screen'>('portrait')
  const [imageShowProgress, setImageShowProgress] = useState(true)
  // 홈 화면 설치와 새 버전 안내 (#6)
  // 블록마다 Tab으로 들어갈 칸(roving tabindex). 방향키로 옮기면 그 칸을 기억한다. (#9)
  const [activeCells, setActiveCells] = useState(INITIAL_ACTIVE_CELLS)
  // 렌더링 뒤 포커스를 옮길 칸 (포커스 모드로 들어갈 때 등)
  const pendingCellFocus = useRef<number | null>(null)
  // 완료 체크를 바꿨을 때 스크린 리더에 읽어 줄 달성률
  const [progressAnnouncement, setProgressAnnouncement] = useState('')
  // 대화상자를 연 버튼. 닫히면 그 버튼으로 포커스를 돌려준다.
  const dialogOpener = useRef<HTMLElement | null>(null)
  // 더보기 버튼에서 위 화살표로 열면 마지막 항목에 포커스를 둔다.
  const moreFocusLast = useRef(false)
  // 실천 칸 드래그 이동 (#13)
  const [drag, setDrag] = useState<DragState | null>(null)
  const dragPointer = useRef<DragPointer | null>(null)
  const dragGhost = useRef<HTMLDivElement | null>(null)
  const autoScrollFrame = useRef<number | null>(null)
  // 드래그를 끝낸 직후 손잡이에서 생기는 click(이동 창 열기)을 무시할 시각까지 (ms)
  const suppressHandleClickUntil = useRef(0)
  const endDragRef = useRef<() => boolean>(() => false)
  // '다른 칸으로 이동' 창 (#13)
  const moveDialog = useRef<HTMLDialogElement>(null)
  const [moveSource, setMoveSource] = useState<number | null>(null)
  const [moveBlock, setMoveBlock] = useState(0)
  const [moveTarget, setMoveTarget] = useState<number | null>(null)
  const pwa = usePwa({
    onOfflineReady: () => showNotice({ message: t.offlineReady, kind: 'success' }),
  })

  const hasUnsavedChanges =
    backupMeta.dirtySince !== null && anyBoardHasContent(boards)
  const atBoardLimit = boards.length >= MAX_BOARDS
  const reminderBase = backupMeta.lastBackupAt ?? backupMeta.dirtySince
  // 옛 주소에서는 이사 안내만 보여 준다. (#53) 옛 앱 다시 설치 안내가 있으면 그것만 보여 준다. (#61)
  const showStorageNotice = !onOldHost && !fromOldApp && !backupMeta.storageNoticeSeen
  const showBackupReminder =
    !onOldHost &&
    !showStorageNotice &&
    hasUnsavedChanges &&
    !backupMeta.remindersOff &&
    reminderBase !== null &&
    now - reminderBase >= REMINDER_INTERVAL_MS &&
    (backupMeta.snoozedUntil === null || now >= backupMeta.snoozedUntil)
  const backupLabel = hasUnsavedChanges
    ? `${t.backupDownload} · ${t.unsavedChanges}`
    : t.backupDownload

  const { writtenCount, completedCount, progress } = getProgress(cells)

  // 탭을 오래 열어 두어도 7일 경과 여부가 갱신되도록 시간을 주기적으로 갱신
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), CLOCK_TICK_MS)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = baseThemeOf(theme, colorTheme)
    // 계절·연도 테마 (#43). 기본 테마(라이트/다크)면 속성을 지운다.
    if (colorTheme) {
      root.dataset.colorTheme = colorTheme
    } else {
      delete root.dataset.colorTheme
    }
    // 모양까지 바꾸는 테마 (#69)
    const themeStyle = themeStyleOf(colorTheme)
    if (themeStyle) {
      root.dataset.style = themeStyle
    } else {
      delete root.dataset.style
    }
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : language
    document.title = t.pageTitle

    // 앱에서 고른 테마에 맞춰 브라우저 상단바 색을 갱신 (테마의 --page 값)
    const pageColor = getComputedStyle(root).getPropertyValue('--page').trim()
    document
      .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
      .forEach((meta) => {
        if (pageColor) {
          meta.content = pageColor
        }
      })

    // 선택한 언어에 맞춰 검색 설명 갱신
    const description = document.querySelector<HTMLMetaElement>(
      'meta[name="description"]',
    )
    if (description) {
      description.content = t.pageDescription
    }
  }, [theme, colorTheme, language, t.pageTitle, t.pageDescription])

  useEffect(() => {
    latestCells.current = cells
  }, [cells])

  // 단축키: Ctrl/Cmd+Z 실행 취소, Ctrl+Y 또는 Ctrl/Cmd+Shift+Z 다시 실행
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) {
        return
      }
      const key = event.key.toLowerCase()
      const isUndo = key === 'z' && !event.shiftKey
      const isRedo =
        (key === 'z' && event.shiftKey) ||
        (key === 'y' && event.ctrlKey && !event.metaKey && !event.shiftKey)
      if (
        (!isUndo && !isRedo) ||
        isTextEntryTarget(event.target) ||
        // 대화상자가 열려 있으면 뒤쪽 보드를 바꾸지 않는다.
        sampleDialog.current?.open ||
        printDialog.current?.open ||
        themeDialog.current?.open ||
        imageDialog.current?.open ||
        moveDialog.current?.open ||
        boardsDialog.current?.open
      ) {
        return
      }
      event.preventDefault()
      stepHistoryRef.current(isUndo ? 'undo' : 'redo')
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      if (textEditTimer.current !== null) {
        window.clearTimeout(textEditTimer.current)
      }
    }
  }, [])

  function showSaveError(result: SaveResult) {
    if (!result.ok) {
      showNotice({ message: result.quota ? t.quotaError : t.saveError, kind: 'error' })
    }
  }

  // 지금 보드의 칸을 바꾸고 저장한다. 저장에 실패해도 화면의 내용은 유지하고 알린다.
  // 오늘(기기 로컬 날짜)의 진척 기록도 함께 갱신한다. (#11)
  function commitCells(nextCells: BoardCell[]) {
    const history = recordSnapshot(currentBoard.history, nextCells, localDateKey())
    const board = { ...withCells(currentBoard, nextCells), history }
    const next: AppData = {
      ...appData,
      boards: boards.map((item) => (item.id === board.id ? board : item)),
    }
    setAppData(next)
    setNotice(null)
    showSaveError(saveBoard(storage, next, board))
  }

  // 테마·언어 같은 앱 전체 설정, 보드 이름처럼 목록에만 있는 값을 저장한다.
  function commitIndex(next: AppData) {
    setAppData(next)
    showSaveError(saveIndex(storage, next))
  }

  // 보드를 추가·삭제하거나 통째로 바꾼다. 저장하지 못하면(용량 초과 등) 화면도 바꾸지 않고 false를 돌려준다.
  function commitBoards(next: AppData) {
    const result = replaceBoards(storage, appData, next)
    if (!result.ok) {
      const message = result.quota ? t.quotaError : t.saveError
      showNotice({ message, kind: 'error' })
      setBoardsMessage(message)
      return false
    }
    setAppData(next)
    return true
  }

  function updateHistory(
    update: History<BoardCell[]> | ((current: History<BoardCell[]>) => History<BoardCell[]>),
    boardId = currentBoard.id,
  ) {
    setHistories((current) => ({
      ...current,
      [boardId]:
        typeof update === 'function' ? update(current[boardId] ?? EMPTY_HISTORY) : update,
    }))
  }

  // 화면 알림을 띄운다. 이전 달성률 안내는 지워서, 알림이 사라질 때 다시 읽히지 않게 한다.
  function showNotice(next: Notice) {
    setNotice(next)
    setProgressAnnouncement('')
  }

  function updateBackupMeta(update: (meta: BackupMeta) => BackupMeta) {
    setBackupMeta((current) => {
      const next = update(current)
      saveBackupMeta(next)
      return next
    })
  }

  function markEdited() {
    if (backupMeta.dirtySince !== null) {
      return
    }
    updateBackupMeta((meta) => ({ ...meta, dirtySince: Date.now() }))
  }

  function markBackedUp() {
    // 백업·복원 버튼을 눌렀을 때만 불린다. (린트가 렌더링 중 호출로 잘못 판단해 끈다)
    // oxlint-disable-next-line react/purity
    const timestamp = Date.now()
    setNow(timestamp)
    updateBackupMeta((meta) => ({
      ...meta,
      lastBackupAt: timestamp,
      dirtySince: null,
      snoozedUntil: null,
    }))
  }

  function snoozeReminder() {
    const timestamp = Date.now()
    setNow(timestamp)
    updateBackupMeta((meta) => ({
      ...meta,
      snoozedUntil: timestamp + REMINDER_INTERVAL_MS,
    }))
  }

  function clearTextEditSession() {
    if (textEditTimer.current !== null) {
      window.clearTimeout(textEditTimer.current)
      textEditTimer.current = null
    }
    const wasEditing = textEditSession.current !== null
    textEditSession.current = null
    return wasEditing
  }

  // 입력 묶음을 끝낸다. 입력했다가 원래대로 되돌렸다면 빈 기록을 지운다.
  function endTextEditSession() {
    if (clearTextEditSession()) {
      updateHistory((current) =>
        dropUnchangedEntry(current, latestCells.current, cellsEqual),
      )
    }
  }

  // 보드가 바뀌기 직전 상태를 기록한다. (새 작업이므로 Redo 기록은 사라진다)
  function recordChange(before: BoardCell[]) {
    updateHistory((current) => pushHistory(current, before))
  }

  function stepHistory(direction: 'undo' | 'redo') {
    const base = clearTextEditSession()
      ? dropUnchangedEntry(history, cells, cellsEqual)
      : history
    const result =
      direction === 'undo' ? undoHistory(base, cells) : redoHistory(base, cells)
    if (result === null) {
      updateHistory(base)
      return
    }

    updateHistory(result.history)
    // 기록된 보드도 현재 규칙으로 정리해 빈 칸이 체크된 채 남지 않게 한다.
    commitCells(normalizeCells(result.value))
    // Undo/Redo도 보드 변경이므로 백업 알림에 반영한다. (#4)
    markEdited()
  }

  useEffect(() => {
    stepHistoryRef.current = stepHistory
  })

  function updateText(index: number, text: string) {
    if (textEditSession.current !== index) {
      endTextEditSession()
      recordChange(cells)
      textEditSession.current = index
    }
    if (textEditTimer.current !== null) {
      window.clearTimeout(textEditTimer.current)
    }
    textEditTimer.current = window.setTimeout(endTextEditSession, TEXT_EDIT_IDLE_MS)

    commitCells(applyTextEdit(cells, index, text))
    markEdited()
  }

  function toggleDone(index: number) {
    const next = toggleCellDone(cells, index)
    if (next === null) {
      return
    }

    endTextEditSession()
    recordChange(cells)
    commitCells(next)
    markEdited()
    // 달성률 변화를 스크린 리더에 알린다. (#9)
    const nextProgress = getProgress(next)
    setProgressAnnouncement(
      `${t.progressLabel} ${nextProgress.progress}%, ${t.completedCount(
        nextProgress.completedCount,
        nextProgress.writtenCount,
      )}`,
    )
  }

  function focusCell(index: number) {
    boardFrame.current
      ?.querySelector<HTMLTextAreaElement>(`[data-cell="${index}"]`)
      ?.focus()
  }

  // 포커스 모드로 들어간 뒤처럼, 다시 그려진 칸에 포커스를 옮긴다.
  useEffect(() => {
    if (pendingCellFocus.current !== null) {
      focusCell(pendingCellFocus.current)
      pendingCellFocus.current = null
    }
  })

  // 보드로 바로 가기: 전체 보기면 중심 목표, 포커스 모드면 보고 있는 블록의 칸으로 간다.
  function focusBoard() {
    focusCell(activeCells[focusMode ? selectedBlock : 4])
  }

  function enterFocusMode(blockIndex: number) {
    setSelectedBlock(blockIndex)
    setFocusMode(true)
    // 누른 확대 버튼이 사라지므로 그 블록의 칸으로 포커스를 옮긴다.
    pendingCellFocus.current = activeCells[blockIndex]
  }

  // 칸 입력창의 키보드 조작 (#9)
  // - 방향키: 커서가 글자 맨 앞/맨 끝이면 옆 칸으로 이동 (포커스 모드에서는 블록 안에서만)
  // - Ctrl/Cmd+Enter: 실천 칸의 완료 체크 바꾸기
  function handleCellKeyDown(
    event: ReactKeyboardEvent<HTMLTextAreaElement>,
    index: number,
  ) {
    // 한글 등 조합 중인 입력은 건드리지 않는다.
    if (event.nativeEvent.isComposing) {
      return
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      if (isDetailCell(index)) {
        event.preventDefault()
        toggleDone(index)
      }
      return
    }
    // Alt/Option+M: 실천 칸을 다른 칸으로 옮기는 창을 연다. (#13)
    // Mac에서는 Option+M이 다른 글자(µ)를 만들므로 key 대신 code로 확인한다.
    if (
      event.code === 'KeyM' &&
      event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey
    ) {
      if (isDetailCell(index)) {
        event.preventDefault()
        openMoveDialog(index)
      }
      return
    }
    if (
      !isArrowKey(event.key) ||
      event.shiftKey ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    ) {
      return
    }
    const input = event.currentTarget
    if (
      !shouldLeaveCell(event.key, input.selectionStart, input.selectionEnd, input.value.length)
    ) {
      return
    }
    const next = getNeighborCell(index, event.key, focusMode ? selectedBlock : null)
    if (next === null) {
      return
    }
    event.preventDefault()
    focusCell(next)
  }

  // ---- 실천 칸 이동 (#13) ----

  // 스크린 리더와 알림에 쓰는 실천 칸 이름: "3번 블록, 실천 5"
  function getActionName(index: number) {
    return t.cellName(getBlockIndex(index) + 1, t.numberedAction(getCellNumber(index) ?? 0))
  }

  // 실천 칸을 옮긴다. 대상 칸에 내용이 있으면 서로 자리를 바꾼다. 실행 취소 기록은 1건만 남긴다.
  function performMove(from: number, to: number) {
    const next = moveCell(cells, from, to)
    if (next === null) {
      return false
    }
    const swapped = hasText(cells[to])
    endTextEditSession()
    recordChange(cells)
    commitCells(next)
    markEdited()
    const name = getActionName(to)
    showNotice({ message: swapped ? t.cellSwapped(name) : t.cellMoved(name), kind: 'success' })
    return true
  }

  function openMoveDialog(index: number) {
    if (!isDetailCell(index) || !hasText(cells[index])) {
      return
    }
    endTextEditSession()
    setMoveSource(index)
    setMoveBlock(getBlockIndex(index))
    setMoveTarget(null)
    openDialog(moveDialog.current)
    // 창을 닫으면 손잡이가 아니라 그 칸의 입력창으로 돌아가게 한다.
    dialogOpener.current =
      boardFrame.current?.querySelector<HTMLElement>(`[data-cell="${index}"]`) ??
      dialogOpener.current
  }

  function closeMoveDialog() {
    moveDialog.current?.close()
  }

  function confirmMove() {
    if (moveSource === null || moveTarget === null) {
      return
    }
    if (performMove(moveSource, moveTarget)) {
      // 옮긴 내용이 있는 칸으로 포커스를 보낸다. (포커스 모드에서 다른 블록으로 옮겼으면 원래 칸에 남는다)
      const destination = boardFrame.current?.querySelector<HTMLElement>(
        `[data-cell="${moveTarget}"]`,
      )
      if (destination) {
        dialogOpener.current = destination
      }
    }
    closeMoveDialog()
  }

  // 포인터 아래의 실천 칸. 드래그 미리보기는 pointer-events: none이라 그 아래 칸을 찾는다.
  function findDropCell(x: number, y: number) {
    const element = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>('[data-move-cell]')
    if (!element || !boardFrame.current?.contains(element)) {
      return null
    }
    const index = Number(element.dataset.moveCell)
    return isDetailCell(index) ? index : null
  }

  function positionGhost(node: HTMLDivElement | null) {
    const pointer = dragPointer.current
    if (node && pointer) {
      // 손가락·커서에 가리지 않게 오른쪽 아래에 두고, 화면 밖으로 나가면 반대쪽으로 옮긴다.
      const offset = 14
      const x =
        pointer.x + offset + node.offsetWidth > window.innerWidth
          ? pointer.x - offset - node.offsetWidth
          : pointer.x + offset
      const y =
        pointer.y + offset + node.offsetHeight > window.innerHeight
          ? pointer.y - offset - node.offsetHeight
          : pointer.y + offset
      node.style.transform = `translate(${Math.max(x, 4)}px, ${Math.max(y, 4)}px)`
    }
  }

  function updateDropTarget() {
    const pointer = dragPointer.current
    if (!pointer?.started) {
      return
    }
    const target = findDropCell(pointer.x, pointer.y)
    setDrag((current) =>
      current === null || current.target === target ? current : { ...current, target },
    )
  }

  // 화면 위·아래 가장자리로 끌면 자동으로 스크롤한다. 스크롤하면 포인터 아래 칸도 바뀐다.
  function runAutoScroll() {
    const pointer = dragPointer.current
    if (!pointer?.started) {
      autoScrollFrame.current = null
      return
    }
    const delta = getAutoScrollDelta(pointer.y, window.innerHeight)
    if (delta !== 0) {
      window.scrollBy(0, delta)
      updateDropTarget()
    }
    autoScrollFrame.current = window.requestAnimationFrame(runAutoScroll)
  }

  function endDrag() {
    const wasDragging = dragPointer.current?.started ?? false
    dragPointer.current = null
    if (autoScrollFrame.current !== null) {
      window.cancelAnimationFrame(autoScrollFrame.current)
      autoScrollFrame.current = null
    }
    document.body.classList.remove('is-dragging-cell')
    setDrag(null)
    return wasDragging
  }

  // 손잡이를 누른다. 아직 드래그는 시작하지 않고, 조금 움직이면 시작한다.
  // 손잡이는 touch-action: none이라 터치에서도 화면 스크롤 대신 드래그가 된다. (칸의 다른 곳은 그대로 스크롤된다)
  function handleMovePointerDown(event: ReactPointerEvent<HTMLButtonElement>, index: number) {
    if (event.button !== 0 || !hasText(cells[index]) || dragPointer.current !== null) {
      return
    }
    // 새로 누를 때는 이전 드래그의 click 무시를 푼다. (터치는 드래그 뒤 click이 오지 않을 수 있다)
    suppressHandleClickUntil.current = 0
    event.currentTarget.setPointerCapture(event.pointerId)
    dragPointer.current = {
      pointerId: event.pointerId,
      from: index,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      started: false,
    }
  }

  function handleMovePointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const pointer = dragPointer.current
    if (pointer === null || pointer.pointerId !== event.pointerId) {
      return
    }
    pointer.x = event.clientX
    pointer.y = event.clientY
    if (!pointer.started) {
      if (!hasMovedEnough(pointer.startX, pointer.startY, pointer.x, pointer.y)) {
        return
      }
      pointer.started = true
      endTextEditSession()
      document.body.classList.add('is-dragging-cell')
      setDrag({ from: pointer.from, target: null })
      autoScrollFrame.current = window.requestAnimationFrame(runAutoScroll)
    }
    event.preventDefault()
    positionGhost(dragGhost.current)
    updateDropTarget()
  }

  function handleMovePointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    const pointer = dragPointer.current
    if (pointer === null || pointer.pointerId !== event.pointerId) {
      return
    }
    const target = pointer.started ? findDropCell(event.clientX, event.clientY) : null
    if (endDrag()) {
      suppressHandleClickUntil.current = event.timeStamp + 500
      if (target !== null && target !== pointer.from) {
        performMove(pointer.from, target)
      }
    }
  }

  function handleMovePointerCancel(event: ReactPointerEvent<HTMLButtonElement>) {
    if (endDrag()) {
      suppressHandleClickUntil.current = event.timeStamp + 500
    }
  }

  // 손잡이를 누르기만 하고 떼면(탭, 클릭, 스크린 리더의 실행) 이동 창을 연다.
  function handleMoveClick(event: ReactMouseEvent<HTMLButtonElement>, index: number) {
    if (event.timeStamp < suppressHandleClickUntil.current) {
      suppressHandleClickUntil.current = 0
      return
    }
    openMoveDialog(index)
  }

  useEffect(() => {
    endDragRef.current = endDrag
  })

  // 드래그 중 Esc를 누르면 옮기지 않고 취소한다.
  useEffect(() => {
    if (drag === null) {
      return
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (endDragRef.current()) {
          suppressHandleClickUntil.current = event.timeStamp + 500
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [drag])

  function rememberActiveCell(index: number) {
    const block = getBlockIndex(index)
    setActiveCells((current) =>
      current[block] === index
        ? current
        : current.map((cell, blockIndex) => (blockIndex === block ? index : cell)),
    )
  }

  // 대화상자를 연 버튼을 기억했다가, 닫히면 그 버튼으로 포커스를 돌려준다.
  // 버튼이 사라졌으면(예: 샘플을 불러와 안내가 없어짐) 보드로 보낸다.
  function openDialog(dialog: HTMLDialogElement | null) {
    dialogOpener.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog?.showModal()
  }

  function restoreDialogFocus() {
    const opener = dialogOpener.current
    dialogOpener.current = null
    if (opener?.isConnected) {
      opener.focus()
    } else {
      focusBoard()
    }
  }

  function resetBoard() {
    if (!window.confirm(t.resetConfirm)) {
      return
    }

    const emptyCells = createInitialCells()
    endTextEditSession()
    if (!cellsEqual(cells, emptyCells)) {
      recordChange(cells)
    }
    commitCells(emptyCells)
    // 모든 보드가 비었으면 잃을 내용이 없으므로 "백업하지 않은 변경"을 해제한다.
    if (!anyBoardHasContent(boards.filter((board) => board.id !== currentBoard.id))) {
      updateBackupMeta((meta) => ({ ...meta, dirtySince: null }))
    }
    setSelectedBlock(4)
    setFocusMode(false)
    showNotice({ message: t.resetSuccess, kind: 'success' })
  }

  function openSampleDialog() {
    endTextEditSession()
    openDialog(sampleDialog.current)
  }

  function closeSampleDialog() {
    sampleDialog.current?.close()
  }

  // 더보기 메뉴가 열리면 첫 항목에 포커스를 두고, 바깥을 누르면 닫는다.
  useEffect(() => {
    if (!moreOpen) {
      return
    }
    const items = moreMenu.current?.querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"]:not(:disabled)',
    )
    items?.[moreFocusLast.current ? items.length - 1 : 0]?.focus()
    moreFocusLast.current = false
    function handlePointerDown(event: PointerEvent) {
      if (!moreMenu.current?.contains(event.target as Node)) {
        setMoreOpen(false)
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [moreOpen])

  function closeMoreMenu(returnFocus: boolean) {
    setMoreOpen(false)
    if (returnFocus) {
      moreButton.current?.focus()
    }
  }

  // 메뉴 키보드 조작: 위/아래 화살표, Home/End로 이동, Esc로 닫기, Tab이면 닫고 다음으로 이동
  function handleMoreMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'),
    )
    const current = items.indexOf(document.activeElement as HTMLButtonElement)
    let next: number | null = null
    if (event.key === 'ArrowDown') {
      next = (current + 1) % items.length
    } else if (event.key === 'ArrowUp') {
      next = (current - 1 + items.length) % items.length
    } else if (event.key === 'Home') {
      next = 0
    } else if (event.key === 'End') {
      next = items.length - 1
    } else if (event.key === 'Escape') {
      event.preventDefault()
      closeMoreMenu(true)
      return
    } else if (event.key === 'Tab') {
      closeMoreMenu(false)
      return
    }
    if (next !== null) {
      event.preventDefault()
      items[next]?.focus()
    }
  }

  // 메뉴 버튼에서 아래/위 화살표로도 메뉴를 연다.
  function handleMoreButtonKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      moreFocusLast.current = event.key === 'ArrowUp'
      setMoreOpen(true)
    }
  }

  function runMoreAction(key: MoreActionKey) {
    // 항목이 사라지기 전에 메뉴 버튼으로 포커스를 돌려 둔다.
    // 대화상자를 닫으면 이 버튼으로 돌아온다.
    closeMoreMenu(true)
    if (key === 'png') {
      openImageDialog()
    } else if (key === 'print') {
      openPrintDialog()
    } else if (key === 'backup') {
      downloadBackup()
    } else if (key === 'restore') {
      openRestorePicker()
    } else if (key === 'theme') {
      openThemeDialog()
    } else if (key === 'install') {
      void pwa.installApp()
    } else if (key === 'samples') {
      openSampleDialog()
    } else {
      resetBoard()
    }
  }

  function openRestorePicker() {
    importInput.current?.click()
  }

  // ---- 색상 테마 (#43) ----
  function openThemeDialog() {
    endTextEditSession()
    openDialog(themeDialog.current)
  }

  function closeThemeDialog() {
    themeDialog.current?.close()
  }

  function chooseTheme(choice: ThemeChoice) {
    commitIndex({ ...appData, ...themeFieldsOf(choice) })
  }

  function openPrintDialog() {
    endTextEditSession()
    openDialog(printDialog.current)
  }

  function closePrintDialog() {
    printDialog.current?.close()
  }

  // 인쇄 전용 보드(.print-sheet)는 항상 그려져 있고 화면에서만 숨겨져 있다.
  // 대화상자가 닫힌 뒤 인쇄 창을 열어야 인쇄물에 대화상자가 찍히지 않는다.
  function printBoard() {
    closePrintDialog()
    window.requestAnimationFrame(() => window.print())
  }

  // 예시 보드를 불러온다. (#7, #10)
  // - 지금 보드가 비어 있으면 그 보드에 채운다. 직전 보드를 Undo 히스토리에 기록하므로 실행 취소로 되돌릴 수 있다. (#5)
  // - 내용이 있으면 덮어쓰지 않고 예시 이름의 새 보드로 추가한다.
  function loadSample() {
    const sampleCells = loadSampleCells(selectedSample, language)
    if (sampleCells === null) {
      return
    }
    const sampleName = getSampleInfo(selectedSample, language).name

    endTextEditSession()
    if (!boardHasContent(cells)) {
      if (!cellsEqual(cells, sampleCells)) {
        recordChange(cells)
      }
      // 테마와 언어는 사용자가 쓰던 설정을 그대로 둔다.
      commitCells(sampleCells)
    } else {
      if (atBoardLimit) {
        return
      }
      const board = createBoard(sampleName, sampleCells)
      if (
        !commitBoards({ ...appData, boards: [...boards, board], currentBoardId: board.id })
      ) {
        closeSampleDialog()
        return
      }
    }
    // 예시 내용은 아직 백업되지 않았으므로 백업 알림에 반영한다. (#4)
    markEdited()
    resetView()
    closeSampleDialog()
    showNotice({
      message: boardHasContent(cells) ? t.sampleAdded(sampleName) : t.sampleLoaded(sampleName),
      kind: 'success',
    })
  }

  function downloadJson(content: unknown, fileName: string) {
    const file = new Blob([JSON.stringify(content, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    // 모달 대화상자가 열려 있으면 바깥(body)은 비활성(inert)이라 파일 이름이 무시될 수 있어 대화상자 안에 붙인다.
    const container = document.querySelector('dialog[open]') ?? document.body
    container.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  // 전체 보드 백업. 백업 알림(#4)은 모든 보드를 받았을 때만 "백업됨"으로 본다.
  function downloadBackup() {
    downloadJson(buildBackup(appData, 'all'), `ninegrid-backup-${todayStamp()}.json`)
    markBackedUp()
    showNotice({ message: t.backupSuccess, kind: 'success' })
  }

  // 지금 보드 1개만 백업한다. 다른 보드는 백업되지 않았으므로 백업 알림 상태는 그대로 둔다.
  function downloadCurrentBoardBackup() {
    downloadJson(buildBackup(appData, 'board'), `ninegrid-board-${todayStamp()}.json`)
    const message = t.boardBackupSuccess(currentBoard.name)
    showNotice({ message, kind: 'success' })
    setBoardsMessage(message)
  }

  function openImageDialog() {
    endTextEditSession()
    openDialog(imageDialog.current)
  }

  function closeImageDialog() {
    imageDialog.current?.close()
  }

  // 화면을 그대로 찍은 PNG. 포커스 모드에서는 보고 있는 블록만 찍는다.
  async function createScreenPng(): Promise<Blob | null> {
    const frame = boardFrame.current
    const captureTarget = focusMode
      ? frame?.querySelector<HTMLElement>('.mandala-block')
      : frame

    if (!captureTarget) {
      return null
    }

    const options = {
      cacheBust: true,
      pixelRatio: 2,
      backgroundColor: getComputedStyle(document.documentElement)
        .getPropertyValue('--page')
        .trim(),
      skipFonts: true,
      style: { margin: '0', maxWidth: 'none' },
    }
    await toPng(captureTarget, options)
    return toBlob(captureTarget, options)
  }

  // 이미지 저장 대화상자에서 고른 형식으로 PNG를 만들고, 휴대폰·태블릿은 공유 창을, 그 밖에는 다운로드를 연다.
  async function saveImage() {
    closeImageDialog()
    setIsExportingPng(true)
    setNotice(null)
    try {
      const isScreen = imageFormat === 'screen'
      const blob = isScreen
        ? await createScreenPng()
        : await createShareImage({
            cells,
            format: imageFormat,
            showProgress: imageShowProgress,
            colors: readShareColors(document.documentElement),
            fontFamily: getComputedStyle(document.body).fontFamily,
            labels: {
              boardName: currentBoard.name,
              progress: t.shareProgress,
              brand: t.shareBrand,
            },
          })

      if (!blob) {
        showNotice({ message: t.pngNoBoard, kind: 'error' })
        return
      }

      const successMessage = isScreen ? t.pngSuccess : t.shareSuccess
      const suffix = isScreen ? '' : `-${imageFormat}`
      const file = new File([blob], `ninegrid-${todayStamp()}${suffix}.png`, {
        type: 'image/png',
      })

      if (canShareFiles) {
        try {
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: 'NineGrid' })
            showNotice({ message: successMessage, kind: 'success' })
            return
          }
        } catch (shareError) {
          // 사용자가 공유 창을 닫았으면 아무것도 하지 않는다. 그 밖의 오류는 다운로드로 대신한다.
          if (shareError instanceof DOMException && shareError.name === 'AbortError') {
            return
          }
        }
      }

      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = file.name
      link.target = '_blank'
      link.rel = 'noopener'
      document.body.append(link)
      try {
        link.click()
      } catch (downloadError) {
        const imageTab = window.open(url, '_blank')
        if (!imageTab) {
          const reason =
            downloadError instanceof Error
              ? downloadError.message
              : String(downloadError)
          throw new Error(
            `Download failed: ${reason}. The browser also blocked opening the image in a new tab.`,
          )
        }
        imageTab.opener = null
      } finally {
        link.remove()
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      showNotice({ message: successMessage, kind: 'success' })
    } catch (error) {
      showNotice({
        message:
          error instanceof Error
            ? t.pngError(error.message)
            : t.pngError(String(error)),
        kind: 'error',
      })
    } finally {
      setIsExportingPng(false)
    }
  }

  function moveFocusBlock(offset: -1 | 1) {
    setSelectedBlock((current) => (current + offset + 9) % 9)
  }

  // JSON 백업 복원 (#10)
  // - 전체 보드 백업: 확인을 받은 뒤 지금 보드 목록을 백업의 보드로 모두 바꾼다. 테마·언어도 백업을 따른다.
  // - 보드 1개 백업(이전 버전 백업 포함): 지금 보드를 덮어쓰지 않고 새 보드로 추가한다.
  async function restoreBackup(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target
    const file = input.files?.[0]
    if (!file) {
      return
    }

    let backup: ParsedBackup | null = null
    try {
      backup = parseBackupFile(JSON.parse(await file.text()))
    } catch {
      // 아래에서 형식 오류로 알린다.
    }
    input.value = ''
    if (backup === null) {
      showNotice({ message: t.invalidBackup, kind: 'error' })
      return
    }
    applyBackup(backup)
  }

  function applyBackup(backup: ParsedBackup) {
    endTextEditSession()
    if (backup.scope === 'all') {
      if (!window.confirm(t.restoreAllConfirm(boards.length, backup.boards.length))) {
        return
      }
      const restored = boardsFromBackup(backup, boards, t.defaultBoardName)
      const restoredLanguage = backup.language ?? language
      const restoredData: AppData = {
        boards: restored,
        currentBoardId: restored[backup.currentIndex]?.id ?? restored[0].id,
        // 테마가 든 백업이면 계절·연도 테마(#43)도 백업대로 되돌린다.
        theme: backup.theme ?? theme,
        colorTheme: backup.theme ? backup.colorTheme : colorTheme,
        language: restoredLanguage,
      }
      if (!commitBoards(restoredData)) {
        return
      }
      // 이전 보드의 실행 취소 기록은 더 쓸 수 없으므로 지운다.
      setHistories({})
      // 복원한 보드는 백업 파일과 같으므로 백업된 상태로 본다.
      markBackedUp()
      resetView()
      showNotice({
        message: getTranslation(restoredLanguage).restoreAllSuccess(restored.length),
        kind: 'success',
      })
      return
    }

    if (boards.length + backup.boards.length > MAX_BOARDS) {
      showNotice({ message: t.boardLimit(MAX_BOARDS), kind: 'error' })
      return
    }
    const added = boardsFromBackup(backup, boards, t.defaultBoardName)
    if (!commitBoards({ ...appData, boards: [...boards, ...added], currentBoardId: added[0].id })) {
      return
    }
    resetView()
    showNotice({ message: t.restoreAdded(added[0].name), kind: 'success' })
  }

  // 보드를 바꾸거나 새로 열 때 보기 상태를 처음으로 되돌린다.
  function resetView() {
    setSelectedBlock(4)
    setFocusMode(false)
    setActiveCells(INITIAL_ACTIVE_CELLS)
  }

  // 옛 주소에서 넘겨받은 보드 (#53)
  // - 이 주소의 보드가 비어 있으면 옮겨 온 보드·테마·언어로 채운다.
  // - 이미 보드가 있으면 지우지 않고, 아직 없는 보드만 추가한다.
  function receiveMigration(backup: ParsedBackup | null) {
    if (backup === null) {
      showNotice({ message: t.moveInvalid, kind: 'error' })
      return
    }
    if (!anyBoardHasContent(boards)) {
      const moved = boardsFromBackup(backup, boards, t.defaultBoardName)
      const movedLanguage = backup.language ?? language
      const movedData: AppData = {
        boards: moved,
        currentBoardId: moved[backup.currentIndex]?.id ?? moved[0].id,
        theme: backup.theme ?? theme,
        colorTheme: backup.theme ? backup.colorTheme : colorTheme,
        language: movedLanguage,
      }
      if (!commitBoards(movedData)) {
        return
      }
      setHistories({})
      resetView()
      showNotice({ message: getTranslation(movedLanguage).movedIn(moved.length), kind: 'success' })
      return
    }

    const fresh = withoutExistingBoards(backup, boards)
    if (fresh.boards.length === 0) {
      showNotice({ message: t.movedAlready, kind: 'success' })
      return
    }
    if (boards.length + fresh.boards.length > MAX_BOARDS) {
      showNotice({ message: t.boardLimit(MAX_BOARDS), kind: 'error' })
      return
    }
    const added = boardsFromBackup(fresh, boards, t.defaultBoardName)
    if (
      !commitBoards({
        ...appData,
        boards: [...boards, ...added],
        currentBoardId: added[fresh.currentIndex]?.id ?? added[0].id,
      })
    ) {
      return
    }
    resetView()
    showNotice({ message: t.movedIn(added.length), kind: 'success' })
  }

  const onMigrationReceived = useEffectEvent(receiveMigration)
  // 새 주소 이사 (#53)
  // - 옛 주소: 보드에 쓴 내용이 없으면 옮길 것이 없으므로 바로 새 주소로 보낸다.
  // - 새 주소: 옛 주소가 # 뒤에 담아 넘긴 보드를 받는다. 주소창에서는 바로 지운다.
  // - 옛 주소: 이사한 뒤 옛 주소의 보드가 그대로면 이미 옮긴 것이므로 바로 새 주소로 보낸다. (#61)
  // - 옛 주소에서 설치한 앱으로 열었으면 새 주소에 표시를 붙여 넘긴다. (#61)
  useEffect(() => {
    if (onOldHost) {
      if (
        shouldForwardFromOldHost(
          initialState.data.boards,
          readMovedFingerprint(),
          window.location.search,
        )
      ) {
        window.location.replace(forwardUrl(null, isStandaloneApp()))
      }
      return
    }
    const { hash, pathname, search } = window.location
    const { migrateHash, fromOldApp: openedFromOldApp } = splitForwardHash(hash)
    if (!migrateHash.startsWith(MIGRATE_HASH_PREFIX) && !openedFromOldApp) {
      return
    }
    window.history.replaceState(null, '', pathname + search)
    if (migrateHash.startsWith(MIGRATE_HASH_PREFIX)) {
      void decodeMigration(migrateHash).then(onMigrationReceived)
    }
  }, [initialState, onOldHost])

  // 옛 주소의 전체 보드를 새 주소로 넘긴다. (#53)
  async function moveToNewAddress() {
    endTextEditSession()
    setIsMoving(true)
    try {
      const payload = await encodeMigration(buildBackup(appData, 'all'))
      // 다음에 옛 주소를 열었을 때 보드가 그대로면 바로 새 주소로 보내도록 지문을 남긴다. (#61)
      try {
        storage.setItem(MOVED_KEY, movedFingerprint(boards))
      } catch {
        // 남기지 못해도 이사는 계속한다. 다음에 옛 주소를 열면 안내가 다시 보일 뿐이다.
      }
      window.location.assign(forwardUrl(payload, isStandaloneApp()))
    } catch {
      setIsMoving(false)
      showNotice({ message: t.moveFailed, kind: 'error' })
    }
  }

  // ---- 여러 보드 (#10) ----

  function openBoardsDialog() {
    endTextEditSession()
    setBoardsMessage('')
    openDialog(boardsDialog.current)
    // 열면 지금 보드 항목에 포커스를 둔다. 방향을 잃지 않고 바로 다른 보드로 Tab 이동할 수 있다.
    boardsDialog.current
      ?.querySelector<HTMLButtonElement>(`[data-board-id="${CSS.escape(currentBoard.id)}"]`)
      ?.focus()
  }

  function closeBoardsDialog() {
    boardsDialog.current?.close()
  }

  // 보드를 전환한다. 칸은 고칠 때마다 저장되므로 전환 전에 따로 저장할 내용은 없다.
  // 입력 묶음만 끝내서 Undo 기록이 다른 보드로 넘어가지 않게 한다.
  function switchBoard(id: string) {
    if (id !== currentBoard.id) {
      endTextEditSession()
      const target = boards.find((board) => board.id === id)
      commitIndex({ ...appData, currentBoardId: id })
      resetView()
      if (target) {
        showNotice({ message: t.boardSwitched(target.name), kind: 'success' })
      }
    }
    closeBoardsDialog()
  }

  // 새 보드나 복제한 보드를 목록에 넣고 연다. 대화상자는 열어 둔 채 이름 칸에 포커스를 둔다.
  function addBoard(board: BoardRecord, message: string) {
    endTextEditSession()
    const index = boards.findIndex((item) => item.id === currentBoard.id)
    const nextBoards = [...boards]
    nextBoards.splice(index + 1, 0, board)
    if (!commitBoards({ ...appData, boards: nextBoards, currentBoardId: board.id })) {
      return false
    }
    resetView()
    setBoardsMessage(message)
    setNotice({ message, kind: 'success' })
    pendingBoardsFocus.current = 'name'
    return true
  }

  function createNewBoard() {
    if (atBoardLimit) {
      return
    }
    const name = nextDefaultName(boards, t.defaultBoardName)
    addBoard(createBoard(name, createInitialCells()), t.boardCreated(name))
  }

  function duplicateCurrentBoard() {
    if (atBoardLimit) {
      return
    }
    const name = cleanBoardName(t.copyBoardName(currentBoard.name))
    const copy = createBoard(
      name,
      cells.map((cell) => ({ ...cell })),
    )
    // 복제본은 아직 백업에 없으므로 내용이 있으면 백업 알림에 반영한다. (#4)
    if (addBoard(copy, t.boardDuplicated(name)) && boardHasContent(cells)) {
      markEdited()
    }
  }

  function renameCurrentBoard() {
    const name = cleanBoardName(nameDraft ?? '')
    setNameDraft(null)
    if (name === '' || name === currentBoard.name) {
      return
    }
    commitIndex({
      ...appData,
      boards: boards.map((board) =>
        board.id === currentBoard.id ? { ...board, name, updatedAt: Date.now() } : board,
      ),
    })
    markEdited()
    setBoardsMessage(t.boardRenamed(name))
  }

  function deleteCurrentBoard() {
    if (boards.length <= 1 || !window.confirm(t.deleteBoardConfirm(currentBoard.name))) {
      return
    }
    endTextEditSession()
    const deleted = currentBoard
    const nextId = boardAfterDelete(boards, deleted.id)
    if (nextId === null) {
      return
    }
    if (
      !commitBoards({
        ...appData,
        boards: boards.filter((board) => board.id !== deleted.id),
        currentBoardId: nextId,
      })
    ) {
      return
    }
    setHistories((current) => {
      const next = { ...current }
      delete next[deleted.id]
      return next
    })
    resetView()
    const message = t.boardDeleted(deleted.name)
    setBoardsMessage(message)
    setNotice({ message, kind: 'success' })
    // 지운 보드 자리 대신 지금 열린 보드의 목록 항목으로 포커스를 옮긴다.
    pendingBoardsFocus.current = nextId
  }

  useEffect(() => {
    const target = pendingBoardsFocus.current
    if (target === null) {
      return
    }
    pendingBoardsFocus.current = null
    if (target === 'name') {
      boardNameInput.current?.focus()
      boardNameInput.current?.select()
    } else {
      boardsDialog.current
        ?.querySelector<HTMLButtonElement>(`[data-board-id="${CSS.escape(target)}"]`)
        ?.focus()
    }
  })

  function renderCell(index: number) {
    const cell = cells[index]
    const isHub = index === CENTER_CELL
    const isSynced = isSyncedTitleCell(index)
    const isSubgoal =
      Math.floor(index / 27) === 1 &&
      Math.floor((index % 9) / 3) === 1 &&
      !isHub
    const isAction = isDetailCell(index)
    const syncedSourceIndex = isSynced
      ? (3 + Math.floor(Math.floor(index / 9) / 3)) * 9 +
        3 +
        Math.floor((index % 9) / 3)
      : -1
    const placeholder = isHub
      ? t.hubPlaceholder
      : isSynced
        ? t.areaExamples[CENTER_GOAL_HINT_INDEX[syncedSourceIndex]] ??
          t.linkedPlaceholder
        : isSubgoal
          ? t.areaExamples[CENTER_GOAL_HINT_INDEX[index]] ?? t.goalPlaceholder
          : t.actionPlaceholder
    // 드래그 중 포인터 아래에 있는 칸(놓을 자리). 원래 칸 위에서는 표시하지 않는다. (#13)
    const isDropTarget = drag !== null && drag.target === index && drag.from !== index
    const cellClass = [
      'mandala-cell',
      isHub ? 'mandala-cell--hub' : '',
      isSubgoal ? 'mandala-cell--subgoal' : '',
      isSynced ? 'mandala-cell--synced' : '',
      cell.done && isAction && hasText(cell) ? 'mandala-cell--done' : '',
      drag?.from === index ? 'mandala-cell--drag-source' : '',
      isDropTarget ? 'mandala-cell--drop-target' : '',
    ]
      .filter(Boolean)
      .join(' ')
    // 스크린 리더가 읽을 칸 이름: "3번 블록, 실천 5" (#9)
    const blockIndex = getBlockIndex(index)
    const cellNumber = getCellNumber(index)
    const cellName = t.cellName(
      blockIndex + 1,
      isHub
        ? t.centerGoal
        : isSynced
          ? t.linkedGoal
          : isSubgoal
            ? t.numberedSubgoal(cellNumber ?? 0)
            : t.numberedAction(cellNumber ?? 0),
    )
    const inputLabel =
      isAction && hasText(cell)
        ? `${cellName}, ${cell.done ? t.doneState : t.notDoneState}`
        : cellName

    return (
      <article className={cellClass} data-move-cell={isAction ? index : undefined} key={index}>
        {/* 놓을 자리를 색만이 아니라 글로도 알려 준다. (#13) */}
        {isDropTarget && (
          <span aria-hidden="true" className="drop-label">
            {hasText(cell) ? t.dropSwap : t.dropMove}
          </span>
        )}
        {/* 연동 칸은 직접 고칠 수 없지만, 방향키로 들어가 내용을 읽을 수 있게 readOnly로 둔다. */}
        <textarea
          aria-label={inputLabel}
          className="mandala-cell__input"
          data-cell={index}
          maxLength={70}
          onBlur={endTextEditSession}
          onChange={(event) => updateText(index, event.target.value)}
          onFocus={() => rememberActiveCell(index)}
          onKeyDown={(event) => handleCellKeyDown(event, index)}
          placeholder={placeholder}
          readOnly={isSynced}
          tabIndex={activeCells[blockIndex] === index ? 0 : -1}
          value={cell.text}
        />
        <div className="mandala-cell__footer">
          {isAction ? (
            <span className="cell-caption">{t.action}</span>
          ) : isSynced ? (
            <span className="cell-caption cell-caption--linked">
              <Link2 aria-hidden="true" size={11} />
              {t.linkedGoal}
            </span>
          ) : isHub ? (
            <span className="cell-caption cell-caption--hub">
              <Target aria-hidden="true" size={11} />
              {t.centerGoal}
            </span>
          ) : (
            <span className="cell-caption">{t.subgoal}</span>
          )}
          {isAction && (
            <span className="cell-actions">
              {/* 드래그 손잡이 (#13). 끌면 다른 칸으로 옮기고, 누르기만 하면 '다른 칸으로 이동' 창을 연다.
                  Tab 순서에서는 빼고, 키보드는 입력창에서 Alt/Option+M으로 같은 창을 연다. */}
              <button
                aria-haspopup="dialog"
                aria-label={t.moveHandle(cellName)}
                className="cell-move"
                disabled={!hasText(cell)}
                onClick={(event) => handleMoveClick(event, index)}
                onLostPointerCapture={handleMovePointerCancel}
                onPointerCancel={handleMovePointerCancel}
                onPointerDown={(event) => handleMovePointerDown(event, index)}
                onPointerMove={handleMovePointerMove}
                onPointerUp={handleMovePointerUp}
                tabIndex={-1}
                title={!hasText(cell) ? t.completedDisabled : `${t.moveHandle(cellName)} (${MOVE_SHORTCUT})`}
                type="button"
              >
                <GripVertical aria-hidden="true" size={11} />
              </button>
              {/* Tab 정지점을 줄이려고 Tab 순서에서는 뺀다. 키보드는 입력창에서 Ctrl/Cmd+Enter로 체크한다. */}
            <button
              aria-label={t.markDone(cellName)}
              aria-pressed={hasText(cell) && cell.done}
              className="cell-check"
              disabled={!hasText(cell)}
              onClick={() => toggleDone(index)}
              tabIndex={-1}
              title={!hasText(cell) ? t.completedDisabled : `${t.markDone(cellName)} (${CHECK_SHORTCUT})`}
              type="button"
            >
              {cell.done && <Check aria-hidden="true" size={11} strokeWidth={3} />}
            </button>
            </span>
          )}
        </div>
      </article>
    )
  }

  // 인쇄 전용 보드. 화면에서는 숨기고 @media print에서만 보인다. (#12)
  function renderPrintSheet() {
    const isBlank = printMode === 'blank'
    const goal = isBlank ? '' : cells[CENTER_CELL].text.trim()
    const printedOn = new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : language, {
      dateStyle: 'long',
    }).format(new Date(now))

    return (
      <div aria-hidden="true" className={`print-sheet ${isBlank ? 'print-sheet--blank' : ''}`}>
        <header className="print-sheet__header">
          <div className="print-sheet__goal">
            <span className="print-sheet__label">{t.centerGoal}</span>
            <span className={`print-sheet__goal-text print-sheet__goal-text--${getPrintTextSize(goal)}`}>
              {goal}
            </span>
          </div>
          <div className="print-sheet__meta">
            {!isBlank && (
              <span>
                {t.progressLabel} {progress}% · {t.completedCount(completedCount, writtenCount)}
              </span>
            )}
            <span>{isBlank ? t.printDateBlank : t.printDate(printedOn)}</span>
          </div>
        </header>
        <div className="print-board">
          {buildPrintBlocks(cells, printMode).map((block, blockIndex) => (
            <div className="print-block" key={blockIndex}>
              {block.map((cell) => (
                <div
                  className={`print-cell print-cell--${cell.kind} print-cell--${cell.textSize}`}
                  key={cell.index}
                >
                  {cell.check && (
                    <span className="print-cell__check">
                      {cell.check === 'done' ? '☑' : '☐'}
                    </span>
                  )}
                  <span className="print-cell__text">{cell.text}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
        <footer className="print-sheet__footer">{t.footerBrand}</footer>
      </div>
    )
  }

  function renderBlock(blockIndex: number) {
    const rowStart = Math.floor(blockIndex / 3) * 3
    const columnStart = (blockIndex % 3) * 3
    // 바깥 블록의 달성률 (#11). 가운데 블록은 실천 칸이 없어 표시하지 않는다.
    const blockProgress = blockIndex === 4 ? null : getBlockProgress(cells, blockIndex)
    const title = getBlockTitle(cells, blockIndex, language)

    return (
      <section
        aria-label={t.blockRegion(
          blockIndex + 1,
          getBlockTitle(cells, blockIndex, language),
        )}
        className={`mandala-block ${selectedBlock === blockIndex ? 'mandala-block--selected' : ''}`}
        key={blockIndex}
      >
        <div className="mandala-block__heading">
          <span>
            <span className="block-number">{String(blockIndex + 1).padStart(2, '0')}</span>
            <span className="block-title">{getBlockTitle(cells, blockIndex, language)}</span>
          </span>
          {blockProgress !== null && (
            <span aria-hidden="true" className="block-count">
              {blockProgress.progress === null
                ? t.blockNoPracticeShort
                : focusMode
                  ? `${blockProgress.progress}% · ${t.completedCount(blockProgress.completedCount, blockProgress.writtenCount)}`
                  : `${blockProgress.completedCount}/${blockProgress.writtenCount}`}
            </span>
          )}
          {!focusMode && (
            <button
              aria-label={t.expandBlock(getBlockTitle(cells, blockIndex, language))}
              className="block-select"
              onClick={() => enterFocusMode(blockIndex)}
              type="button"
            >
              {t.expand}
            </button>
          )}
          {blockProgress !== null && (
            <BlockMeter
              block={blockProgress}
              className="block-meter--heading"
              label={
                focusMode ? t.focusBlockProgress(title) : t.blockProgressLabel(title)
              }
              t={t}
            />
          )}
        </div>
        <div className="mandala-block__cells">
          {Array.from({ length: 9 }, (_, localIndex) => {
            const row = rowStart + Math.floor(localIndex / 3)
            const column = columnStart + (localIndex % 3)
            return renderCell(row * 9 + column)
          })}
        </div>
      </section>
    )
  }

  // 더보기 메뉴 항목. 순서는 상단 버튼(toolbar-secondary)과 같고, 동작은 runMoreAction에서 처리한다.
  const moreActions: {
    key: MoreActionKey
    label: string
    Icon: LucideIcon
    disabled?: boolean
    dot?: boolean
  }[] = [
    { key: 'png', label: t.pngDownload, Icon: Image, disabled: isExportingPng },
    { key: 'print', label: t.printButton, Icon: Printer },
    { key: 'backup', label: t.backupDownload, Icon: Download, dot: hasUnsavedChanges },
    { key: 'restore', label: t.backupRestore, Icon: Upload },
    { key: 'theme', label: t.colorTheme, Icon: Palette },
    ...(pwa.canInstall ? [{ key: 'install' as const, label: t.installApp, Icon: MonitorDown }] : []),
    { key: 'samples', label: t.samples, Icon: LayoutTemplate },
    { key: 'reset', label: t.reset, Icon: RotateCcw },
  ]

  return (
    <main className="app-shell min-h-screen">
      <a
        className="skip-link"
        href="#board"
        onClick={(event) => {
          event.preventDefault()
          focusBoard()
        }}
      >
        {t.skipToBoard}
      </a>
      <header className="topbar">
        <a aria-label={t.homeLabel} className="brand" href="/">
          <span aria-hidden="true" className="brand-mark">
            <span />
            <span />
            <span />
            <span />
            <span />
            <span />
            <span />
            <span />
            <span />
          </span>
          <span className="brand-name">nine<span>grid</span></span>
        </a>
        <div className="topbar__actions">
          <button
            className={`toolbar-button toolbar-button--focus ${focusMode ? 'is-active' : ''}`}
            onClick={() => setFocusMode((active) => !active)}
            type="button"
          >
            {focusMode ? (
              <Grid2X2 aria-hidden="true" size={16} />
            ) : (
              <Focus aria-hidden="true" size={16} />
            )}
            <span>{focusMode ? t.showAll : t.focusMode}</span>
          </button>
          <span className="toolbar-divider" />
          <button
            aria-label={t.undo}
            className="icon-button icon-button--history"
            disabled={!canUndo(history)}
            onClick={() => stepHistory('undo')}
            title={`${t.undo} (${UNDO_SHORTCUT})`}
            type="button"
          >
            <Undo2 aria-hidden="true" size={17} />
          </button>
          <button
            aria-label={t.redo}
            className="icon-button icon-button--history"
            disabled={!canRedo(history)}
            onClick={() => stepHistory('redo')}
            title={`${t.redo} (${REDO_SHORTCUT})`}
            type="button"
          >
            <Redo2 aria-hidden="true" size={17} />
          </button>
          <span className="toolbar-divider" />
          <button
            aria-label={t.pngDownload}
            className="icon-button toolbar-secondary"
            disabled={isExportingPng}
            onClick={openImageDialog}
            title={t.pngDownload}
            type="button"
          >
            <Image aria-hidden="true" size={17} />
          </button>
          <button
            aria-label={t.printButton}
            className="icon-button toolbar-secondary"
            onClick={openPrintDialog}
            title={t.printButton}
            type="button"
          >
            <Printer aria-hidden="true" size={17} />
          </button>
          <button
            aria-label={backupLabel}
            className="icon-button icon-button--backup toolbar-secondary"
            onClick={downloadBackup}
            title={backupLabel}
            type="button"
          >
            <Download aria-hidden="true" size={17} />
            {hasUnsavedChanges && (
              <span aria-hidden="true" className="unsaved-dot" />
            )}
          </button>
          <button
            aria-label={t.backupRestore}
            className="icon-button toolbar-secondary"
            onClick={openRestorePicker}
            title={t.backupRestore}
            type="button"
          >
            <Upload aria-hidden="true" size={17} />
          </button>
          <input
            accept="application/json,.json"
            aria-label={t.backupFile}
            className="visually-hidden"
            onChange={restoreBackup}
            ref={importInput}
            type="file"
          />
          <button
            aria-label={`${t.colorTheme}: ${t.themeNames[themeChoice]}`}
            className="icon-button toolbar-secondary"
            onClick={openThemeDialog}
            title={t.colorTheme}
            type="button"
          >
            <Palette aria-hidden="true" size={17} />
          </button>
          <label className="language-picker">
            <span className="visually-hidden">{t.languageLabel}</span>
            <select
              aria-label={t.languageLabel}
              onChange={(event) => {
                if (isLanguage(event.target.value)) {
                  commitIndex({ ...appData, language: event.target.value })
                }
              }}
              value={language}
            >
              <option value="ko">KO</option>
              <option value="en">EN</option>
              <option value="ja">JA</option>
              <option value="zh">ZH</option>
            </select>
            <ChevronDown aria-hidden="true" size={12} />
          </label>
          {pwa.canInstall && (
            <button
              aria-label={t.installApp}
              className="icon-button toolbar-secondary"
              onClick={() => void pwa.installApp()}
              title={t.installApp}
              type="button"
            >
              <MonitorDown aria-hidden="true" size={17} />
            </button>
          )}
          <span className="toolbar-divider" />
          <button
            aria-label={t.samples}
            className="icon-button toolbar-secondary"
            onClick={openSampleDialog}
            title={t.samples}
            type="button"
          >
            <LayoutTemplate aria-hidden="true" size={17} />
          </button>
          <button
            aria-label={t.reset}
            className="icon-button icon-button--reset toolbar-secondary"
            onClick={resetBoard}
            title={t.reset}
            type="button"
          >
            <RotateCcw aria-hidden="true" size={17} />
          </button>
          {/* 좁은 화면(760px 이하)에서만 보이는 더보기 메뉴. 위의 toolbar-secondary 버튼을 모은다. */}
          <div className="toolbar-more" ref={moreMenu}>
            <button
              aria-controls="toolbar-more-menu"
              aria-expanded={moreOpen}
              aria-haspopup="menu"
              aria-label={hasUnsavedChanges ? `${t.moreActions} · ${t.unsavedChanges}` : t.moreActions}
              className="icon-button icon-button--backup"
              onClick={() => setMoreOpen((open) => !open)}
              onKeyDown={handleMoreButtonKeyDown}
              ref={moreButton}
              title={t.moreActions}
              type="button"
            >
              <Ellipsis aria-hidden="true" size={17} />
              {hasUnsavedChanges && <span aria-hidden="true" className="unsaved-dot" />}
            </button>
            {moreOpen && (
              <div
                aria-label={t.moreActions}
                className="toolbar-more__menu"
                id="toolbar-more-menu"
                onKeyDown={handleMoreMenuKeyDown}
                role="menu"
                tabIndex={-1}
              >
                {moreActions.map(({ key, label, Icon, disabled, dot }) => (
                  <button
                    className="toolbar-more__item"
                    disabled={disabled}
                    key={key}
                    onClick={() => runMoreAction(key)}
                    role="menuitem"
                    tabIndex={-1}
                    type="button"
                  >
                    <Icon aria-hidden="true" size={17} />
                    <span>{label}</span>
                    {dot && (
                      <>
                        <span className="visually-hidden">{` · ${t.unsavedChanges}`}</span>
                        <span aria-hidden="true" className="toolbar-more__dot" />
                      </>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>

      {onOldHost && (
        <section
          aria-label={t.moveLabel}
          className="backup-banner backup-banner--warning"
          role="status"
        >
          <Info aria-hidden="true" className="backup-banner__icon" size={16} />
          <p className="backup-banner__message">{t.moveNotice(NEW_HOST)}</p>
          <div className="backup-banner__actions">
            <button
              className="banner-button banner-button--primary"
              disabled={isMoving}
              onClick={() => void moveToNewAddress()}
              type="button"
            >
              {t.moveNow}
            </button>
            <button className="banner-button" onClick={downloadBackup} type="button">
              {t.backupNow}
            </button>
          </div>
        </section>
      )}

      {fromOldApp && (
        <section
          aria-label={t.oldAppLabel}
          className="backup-banner backup-banner--warning"
          role="status"
        >
          <Info aria-hidden="true" className="backup-banner__icon" size={16} />
          <p className="backup-banner__message">{t.oldAppNotice(NEW_HOST)}</p>
          <div className="backup-banner__actions">
            <button
              className="banner-button banner-button--primary"
              onClick={downloadBackup}
              type="button"
            >
              {t.backupNow}
            </button>
            <button className="banner-button" onClick={() => setFromOldApp(false)} type="button">
              {t.storageNoticeConfirm}
            </button>
          </div>
        </section>
      )}

      {pwa.needRefresh && (
        <section
          aria-label={t.updateLabel}
          className="backup-banner backup-banner--info"
          role="status"
        >
          <RefreshCw aria-hidden="true" className="backup-banner__icon" size={16} />
          <p className="backup-banner__message">{t.updateAvailable}</p>
          <div className="backup-banner__actions">
            <button
              className="banner-button banner-button--primary"
              onClick={() => void pwa.applyUpdate()}
              type="button"
            >
              {t.updateNow}
            </button>
            <button className="banner-button" onClick={pwa.dismissUpdate} type="button">
              {t.remindLater}
            </button>
          </div>
        </section>
      )}

      {showStorageNotice ? (
        <section
          aria-label={t.storageNoticeLabel}
          className="backup-banner backup-banner--info"
          role="status"
        >
          <Info aria-hidden="true" className="backup-banner__icon" size={16} />
          <p className="backup-banner__message">{t.storageNotice}</p>
          <div className="backup-banner__actions">
            <button
              className="banner-button banner-button--primary"
              onClick={() =>
                updateBackupMeta((meta) => ({ ...meta, storageNoticeSeen: true }))
              }
              type="button"
            >
              {t.storageNoticeConfirm}
            </button>
          </div>
        </section>
      ) : (
        showBackupReminder && (
          <section
            aria-label={t.backupReminderLabel}
            className="backup-banner backup-banner--warning"
            role="status"
          >
            <Download aria-hidden="true" className="backup-banner__icon" size={16} />
            <p className="backup-banner__message">
              {backupMeta.lastBackupAt === null
                ? t.backupReminderNever
                : t.backupReminderStale(
                    Math.floor((now - backupMeta.lastBackupAt) / (24 * 60 * 60 * 1000)),
                  )}
            </p>
            <div className="backup-banner__actions">
              <button
                className="banner-button banner-button--primary"
                onClick={downloadBackup}
                type="button"
              >
                {t.backupNow}
              </button>
              <button className="banner-button" onClick={snoozeReminder} type="button">
                {t.remindLater}
              </button>
              <button
                className="banner-button banner-button--quiet"
                onClick={() =>
                  updateBackupMeta((meta) => ({ ...meta, remindersOff: true }))
                }
                type="button"
              >
                {t.dontShowAgain}
              </button>
            </div>
          </section>
        )
      )}

      <nav aria-label={t.boardListLabel} className="board-switcher">
        <button
          aria-haspopup="dialog"
          aria-label={t.boardsOpen(currentBoard.name)}
          className="board-switcher__button"
          onClick={openBoardsDialog}
          title={t.boardsTitle}
          type="button"
        >
          <Layers aria-hidden="true" size={16} />
          <span className="board-switcher__name">{currentBoard.name}</span>
          <ChevronDown aria-hidden="true" size={14} />
        </button>
        <span aria-hidden="true" className="board-switcher__count">
          {t.boardCount(boards.length, MAX_BOARDS)}
        </span>
      </nav>

      <section aria-label={t.progressLabel} className="overview">
        <div className="overview__intro">
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            {t.eyebrow}
          </div>
          <h1>{t.headline} <span>{t.headlineAccent}</span></h1>
          <p>{t.intro}</p>
          {!boardHasContent(cells) && (
            <div className="sample-hint">
              <span>{t.samplesHint}</span>
              <button
                className="banner-button banner-button--primary sample-hint__button"
                onClick={openSampleDialog}
                type="button"
              >
                <LayoutTemplate aria-hidden="true" size={14} />
                {t.samplesOpen}
              </button>
            </div>
          )}
        </div>
        <div className="progress-card">
          <div className="progress-card__top">
            <span>{t.progressLabel}</span>
            <span className="progress-percent">{progress}<small>%</small></span>
          </div>
          <div
            aria-label={`${t.progressLabel} ${progress}%`}
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={progress}
            aria-valuetext={`${progress}%, ${t.completedCount(completedCount, writtenCount)}`}
            className="progress-track"
            role="progressbar"
          >
            <span style={{ width: `${progress}%` }} />
          </div>
          <div className="progress-card__bottom">
            <span>
              {completedCount === 0
                ? t.writtenSummary(writtenCount)
                : t.completedCount(completedCount, writtenCount)}
            </span>
            <span>{t.detailCount}</span>
          </div>
        </div>
      </section>

      <section className={`workspace ${focusMode ? 'workspace--focus' : ''}`}>
        <div className="board-toolbar">
          <div className="board-toolbar__label">
            <span className="board-icon"><Grid2X2 aria-hidden="true" size={15} /></span>
            {focusMode ? (
              <div className="focus-select-wrap">
                <button
                  aria-label={t.previousBlock(
                    getBlockTitle(cells, (selectedBlock + 8) % 9, language),
                  )}
                  className="focus-nav-button"
                  onClick={() => moveFocusBlock(-1)}
                  title={t.previousBlock(
                    getBlockTitle(cells, (selectedBlock + 8) % 9, language),
                  )}
                  type="button"
                >
                  <ArrowLeft aria-hidden="true" size={15} />
                </button>
                <select
                  aria-label={t.editAreaLabel}
                  className="focus-select"
                  onChange={(event) => setSelectedBlock(Number(event.target.value))}
                  value={selectedBlock}
                >
                  {Array.from({ length: 9 }, (_, index) => (
                    <option key={index} value={index}>
                      {`${String(index + 1).padStart(2, '0')} · ${getBlockTitle(cells, index, language)}`}
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden="true" size={14} />
                <button
                  aria-label={t.nextBlock(
                    getBlockTitle(cells, (selectedBlock + 1) % 9, language),
                  )}
                  className="focus-nav-button"
                  onClick={() => moveFocusBlock(1)}
                  title={t.nextBlock(
                    getBlockTitle(cells, (selectedBlock + 1) % 9, language),
                  )}
                  type="button"
                >
                  <ArrowRight aria-hidden="true" size={15} />
                </button>
              </div>
            ) : (
              <span>{t.boardLabel} <span className="board-dim">· {t.boardSize}</span></span>
            )}
          </div>
          <div className="board-toolbar__hint">
            {notice ? (
              <span className={`notice notice--${notice.kind}`}>{notice.message}</span>
            ) : (
              <>
                <span className="autosave-dot" />
                {t.autoSaving}
                <span className="hint-divider">·</span>
                {focusMode ? t.focusModeHint : t.fullModeHint}
              </>
            )}
          </div>
        </div>

        {/* 알림과 달성률 변화를 스크린 리더에 읽어 준다. 내용이 바뀌어야 읽히므로 영역은 항상 둔다. (#9) */}
        <div className="visually-hidden" role="status">
          {notice?.kind === 'success' ? notice.message : notice ? '' : progressAnnouncement}
        </div>
        <div className="visually-hidden" role="alert">
          {notice?.kind === 'error' ? notice.message : ''}
        </div>

        <div
          className={`board-frame ${focusMode ? 'board-frame--focus' : ''}`}
          id="board"
          ref={boardFrame}
        >
          <div
            aria-describedby="board-keyboard-hint"
            aria-label={t.boardLabel}
            className={`mandala-board ${drag !== null ? 'mandala-board--dragging' : ''}`}
            role="group"
          >
            {focusMode ? renderBlock(selectedBlock) : Array.from({ length: 9 }, (_, index) => renderBlock(index))}
          </div>
        </div>

        {/* 드래그 중 포인터를 따라다니는 미리보기 (#13) */}
        {drag !== null && (
          <div
            aria-hidden="true"
            className="drag-ghost"
            ref={(node) => {
              dragGhost.current = node
              positionGhost(node)
            }}
          >
            <span className="drag-ghost__text">{cells[drag.from].text}</span>
            <span className="drag-ghost__target">
              {drag.target !== null && drag.target !== drag.from
                ? `→ ${getActionName(drag.target)} · ${hasText(cells[drag.target]) ? t.dropSwap : t.dropMove}`
                : getActionName(drag.from)}
            </span>
          </div>
        )}

        <div className="board-legend">
          <span><i className="legend-dot legend-dot--goal" /> {t.legendCenter}</span>
          <span><i className="legend-dot legend-dot--linked" /> {t.legendLinked}</span>
          <span><i className="legend-dot legend-dot--action" /> {t.legendAction}</span>
        </div>
        <p className="board-keyboard-hint" id="board-keyboard-hint">
          {t.keyboardHint(CHECK_SHORTCUT, MOVE_SHORTCUT)}
        </p>
      </section>

      {/* 영역별 달성률과 진척 기록 (#11). 보드마다 따로 계산·저장한다. */}
      <section aria-label={t.blockProgressTitle} className="insights">
        <BlockProgressList
          cells={cells}
          getTitle={(blockIndex) => getBlockTitle(cells, blockIndex, language)}
          onSelect={(blockIndex) => {
            enterFocusMode(blockIndex)
          }}
          t={t}
        />
        <ProgressHistoryChart
          current={createSnapshot(cells, localDateKey(new Date(now)))}
          history={currentBoard.history}
          key={currentBoard.id}
          language={language}
          t={t}
        />
      </section>

      {/* 바깥(배경) 클릭으로 닫기는 마우스용 보조 동작이다. 키보드는 Esc와 닫기 버튼으로 닫는다. */}
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
      <dialog
        aria-labelledby="sample-dialog-title"
        className="sample-dialog"
        onClose={restoreDialogFocus}
        onClick={(event) => {
          // 바깥(배경)을 누르면 닫는다.
          if (event.target === event.currentTarget) {
            closeSampleDialog()
          }
        }}
        ref={sampleDialog}
      >
        <form
          className="sample-dialog__body"
          method="dialog"
          onSubmit={(event) => {
            event.preventDefault()
            loadSample()
          }}
        >
          <div className="sample-dialog__header">
            <h2 id="sample-dialog-title">{t.sampleDialogTitle}</h2>
            <button
              aria-label={t.cancel}
              className="sample-dialog__close"
              onClick={closeSampleDialog}
              title={t.cancel}
              type="button"
            >
              <X aria-hidden="true" size={16} />
            </button>
          </div>
          <p className="sample-dialog__intro">{t.sampleDialogIntro}</p>

          <fieldset className="sample-options">
            <legend className="visually-hidden">{t.sampleChoiceLabel}</legend>
            {SAMPLE_IDS.map((id) => {
              const info = getSampleInfo(id, language)
              const { completedCount, writtenCount } = getProgress(
                loadSampleCells(id, language) ?? [],
              )
              return (
                <label
                  className={`sample-option ${selectedSample === id ? 'is-selected' : ''}`}
                  key={id}
                >
                  <input
                    checked={selectedSample === id}
                    name="sample"
                    onChange={() => setSelectedSample(id)}
                    type="radio"
                    value={id}
                  />
                  <span className="sample-option__text">
                    <span className="sample-option__name">{info.name}</span>
                    <span className="sample-option__description">{info.description}</span>
                    <span className="sample-option__progress">
                      {t.sampleProgress(completedCount, writtenCount)}
                    </span>
                  </span>
                </label>
              )
            })}
          </fieldset>

          {!boardHasContent(cells) ? (
            <p className="sample-dialog__note">{t.sampleEmptyBoard}</p>
          ) : atBoardLimit ? (
            <div className="sample-dialog__warning" id="sample-limit" role="note">
              <Info aria-hidden="true" size={15} />
              <p>{t.boardLimit(MAX_BOARDS)}</p>
            </div>
          ) : (
            <p className="sample-dialog__note">{t.sampleNewBoard}</p>
          )}

          <div className="sample-dialog__actions">
            <button className="banner-button" onClick={closeSampleDialog} type="button">
              {t.cancel}
            </button>
            <button
              aria-describedby={boardHasContent(cells) && atBoardLimit ? 'sample-limit' : undefined}
              className="banner-button banner-button--primary"
              disabled={boardHasContent(cells) && atBoardLimit}
              type="submit"
            >
              {t.sampleLoad}
            </button>
          </div>
        </form>
      </dialog>

      {/* 실천 칸을 다른 칸으로 옮기는 창 (#13). 드래그를 못 쓰는 키보드·스크린 리더·포커스 모드에서 쓴다. */}
      {/* 바깥(배경) 클릭으로 닫기는 마우스용 보조 동작이다. 키보드는 Esc와 닫기 버튼으로 닫는다. */}
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
      <dialog
        aria-labelledby="move-dialog-title"
        className="sample-dialog"
        onClose={() => {
          setMoveSource(null)
          restoreDialogFocus()
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            closeMoveDialog()
          }
        }}
        ref={moveDialog}
      >
        {moveSource !== null && (
          <form
            className="sample-dialog__body"
            method="dialog"
            onSubmit={(event) => {
              event.preventDefault()
              confirmMove()
            }}
          >
            <div className="sample-dialog__header">
              <h2 id="move-dialog-title">{t.moveTitle}</h2>
              <button
                aria-label={t.cancel}
                className="sample-dialog__close"
                onClick={closeMoveDialog}
                title={t.cancel}
                type="button"
              >
                <X aria-hidden="true" size={16} />
              </button>
            </div>
            <p className="sample-dialog__intro move-dialog__source">
              {t.moveSource(getActionName(moveSource), cells[moveSource].text)}
            </p>

            <label className="move-dialog__field">
              <span>{t.moveBlockLabel}</span>
              <select
                onChange={(event) => {
                  setMoveBlock(Number(event.target.value))
                  setMoveTarget(null)
                }}
                value={moveBlock}
              >
                {OUTER_BLOCKS.map((blockIndex) => (
                  <option key={blockIndex} value={blockIndex}>
                    {`${String(blockIndex + 1).padStart(2, '0')} · ${getBlockTitle(cells, blockIndex, language)}`}
                  </option>
                ))}
              </select>
            </label>

            <fieldset className="move-grid">
              <legend>{t.moveTargetLabel}</legend>
              {Array.from({ length: 9 }, (_, local) => {
                const index = getCellIndex(moveBlock, local)
                if (!getActionCells(moveBlock).includes(index)) {
                  // 블록 가운데는 연동된 제목 칸이라 옮길 수 없다. 위치를 알 수 있게 제목만 보여 준다.
                  return (
                    <span aria-hidden="true" className="move-grid__title" key={index}>
                      {getBlockTitle(cells, moveBlock, language)}
                    </span>
                  )
                }
                const target = cells[index]
                const isSource = index === moveSource
                return (
                  <label
                    className={`move-grid__option ${moveTarget === index ? 'is-selected' : ''} ${isSource ? 'is-source' : ''}`}
                    key={index}
                  >
                    <input
                      checked={moveTarget === index}
                      disabled={isSource}
                      name="move-target"
                      onChange={() => setMoveTarget(index)}
                      type="radio"
                      value={index}
                    />
                    <span className="move-grid__number">
                      {t.numberedAction(getCellNumber(index) ?? 0)}
                      {isSource && <span className="visually-hidden">{`, ${t.moveCurrent}`}</span>}
                    </span>
                    <span className={`move-grid__text ${hasText(target) ? '' : 'is-empty'}`}>
                      {isSource ? t.moveCurrent : hasText(target) ? target.text : t.moveEmpty}
                    </span>
                  </label>
                )
              })}
            </fieldset>

            <p className="sample-dialog__note">{t.moveNote}</p>

            <div className="sample-dialog__actions">
              <button className="banner-button" onClick={closeMoveDialog} type="button">
                {t.cancel}
              </button>
              <button
                className="banner-button banner-button--primary"
                disabled={moveTarget === null}
                type="submit"
              >
                {moveTarget !== null && hasText(cells[moveTarget]) ? t.dropSwap : t.moveConfirm}
              </button>
            </div>
          </form>
        )}
      </dialog>

      {/* 색상 테마 (#43): 고르면 바로 바뀐다. */}
      {/* 바깥(배경) 클릭으로 닫기는 마우스용 보조 동작이다. 키보드는 Esc와 닫기 버튼으로 닫는다. */}
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
      <dialog
        aria-labelledby="theme-dialog-title"
        className="sample-dialog"
        onClose={restoreDialogFocus}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            closeThemeDialog()
          }
        }}
        ref={themeDialog}
      >
        <div className="sample-dialog__body">
          <div className="sample-dialog__header">
            <h2 id="theme-dialog-title">{t.colorTheme}</h2>
            <button
              aria-label={t.close}
              className="sample-dialog__close"
              onClick={closeThemeDialog}
              title={t.close}
              type="button"
            >
              <X aria-hidden="true" size={16} />
            </button>
          </div>
          <p className="sample-dialog__intro">{t.colorThemeIntro}</p>

          <fieldset className="sample-options theme-options">
            <legend className="visually-hidden">{t.colorThemeLabel}</legend>
            {THEME_CHOICES.map((choice) => (
              <label
                className={`sample-option theme-option ${themeChoice === choice ? 'is-selected' : ''}`}
                key={choice}
              >
                <input
                  checked={themeChoice === choice}
                  name="color-theme"
                  onChange={() => chooseTheme(choice)}
                  type="radio"
                  value={choice}
                />
                <span aria-hidden="true" className={`theme-swatch theme-swatch--${choice}`}>
                  <span />
                  <span />
                  <span />
                </span>
                <span className="sample-option__text">
                  <span className="sample-option__name">{t.themeNames[choice]}</span>
                  <span className="sample-option__description">
                    {t.themeDescriptions[choice]}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>

          <div className="sample-dialog__actions">
            <button
              className="banner-button banner-button--primary"
              onClick={closeThemeDialog}
              type="button"
            >
              {t.close}
            </button>
          </div>
        </div>
      </dialog>

      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
      <dialog
        aria-labelledby="print-dialog-title"
        className="sample-dialog"
        onClose={restoreDialogFocus}
        onClick={(event) => {
          // 바깥(배경)을 누르면 닫는다.
          if (event.target === event.currentTarget) {
            closePrintDialog()
          }
        }}
        ref={printDialog}
      >
        <form
          className="sample-dialog__body"
          method="dialog"
          onSubmit={(event) => {
            event.preventDefault()
            printBoard()
          }}
        >
          <div className="sample-dialog__header">
            <h2 id="print-dialog-title">{t.printButton}</h2>
            <button
              aria-label={t.cancel}
              className="sample-dialog__close"
              onClick={closePrintDialog}
              title={t.cancel}
              type="button"
            >
              <X aria-hidden="true" size={16} />
            </button>
          </div>
          <p className="sample-dialog__intro">{t.printDialogIntro}</p>

          <fieldset className="sample-options">
            <legend className="visually-hidden">{t.printChoiceLabel}</legend>
            {(
              [
                ['current', t.printCurrent, t.printCurrentDescription],
                ['blank', t.printBlank, t.printBlankDescription],
              ] as const
            ).map(([mode, name, description]) => (
              <label
                className={`sample-option ${printMode === mode ? 'is-selected' : ''}`}
                key={mode}
              >
                <input
                  checked={printMode === mode}
                  name="print-mode"
                  onChange={() => setPrintMode(mode)}
                  type="radio"
                  value={mode}
                />
                <span className="sample-option__text">
                  <span className="sample-option__name">{name}</span>
                  <span className="sample-option__description">{description}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <p className="sample-dialog__note">{t.printDeviceHint}</p>

          <div className="sample-dialog__actions">
            <button className="banner-button" onClick={closePrintDialog} type="button">
              {t.cancel}
            </button>
            <button className="banner-button banner-button--primary" type="submit">
              {t.printConfirm}
            </button>
          </div>
        </form>
      </dialog>

      {/* 이미지 저장·공유 (#44): SNS용 형식 3가지와 화면 그대로 */}
      {/* 바깥(배경) 클릭으로 닫기는 마우스용 보조 동작이다. 키보드는 Esc와 닫기 버튼으로 닫는다. */}
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
      <dialog
        aria-labelledby="image-dialog-title"
        className="sample-dialog"
        onClose={restoreDialogFocus}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            closeImageDialog()
          }
        }}
        ref={imageDialog}
      >
        <form
          className="sample-dialog__body"
          method="dialog"
          onSubmit={(event) => {
            event.preventDefault()
            void saveImage()
          }}
        >
          <div className="sample-dialog__header">
            <h2 id="image-dialog-title">{t.pngDownload}</h2>
            <button
              aria-label={t.cancel}
              className="sample-dialog__close"
              onClick={closeImageDialog}
              title={t.cancel}
              type="button"
            >
              <X aria-hidden="true" size={16} />
            </button>
          </div>
          <p className="sample-dialog__intro">{t.imageDialogIntro}</p>

          <fieldset className="sample-options">
            <legend className="visually-hidden">{t.imageChoiceLabel}</legend>
            {[
              ...SHARE_FORMATS.map((format) => {
                const labels = {
                  portrait: [t.sharePortrait, t.sharePortraitDescription],
                  square: [t.shareSquare, t.shareSquareDescription],
                  story: [t.shareStory, t.shareStoryDescription],
                } as const
                return [format, ...labels[format]] as const
              }),
              ['screen', t.shareScreen, t.shareScreenDescription] as const,
            ].map(([format, name, description]) => (
              <label
                className={`sample-option ${imageFormat === format ? 'is-selected' : ''}`}
                key={format}
              >
                <input
                  checked={imageFormat === format}
                  name="image-format"
                  onChange={() => setImageFormat(format)}
                  type="radio"
                  value={format}
                />
                <span className="sample-option__text">
                  <span className="sample-option__name">{name}</span>
                  <span className="sample-option__description">{description}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <label className="image-dialog__toggle">
            <input
              checked={imageShowProgress}
              disabled={imageFormat === 'screen'}
              onChange={(event) => setImageShowProgress(event.target.checked)}
              type="checkbox"
            />
            <span>{t.shareShowProgress}</span>
          </label>

          <div className="sample-dialog__actions">
            <button className="banner-button" onClick={closeImageDialog} type="button">
              {t.cancel}
            </button>
            <button
              className="banner-button banner-button--primary"
              disabled={isExportingPng}
              type="submit"
            >
              {canShareFiles ? t.imageShare : t.imageSave}
            </button>
          </div>
        </form>
      </dialog>

      {/* 보드 목록: 보드 전환, 새 보드, 이름 변경, 복제, 보드 1개 백업, 삭제 (#10) */}
      {/* 바깥(배경) 클릭으로 닫기는 마우스용 보조 동작이다. 키보드는 Esc와 닫기 버튼으로 닫는다. */}
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
      <dialog
        aria-describedby="boards-dialog-intro"
        aria-labelledby="boards-dialog-title"
        className="sample-dialog boards-dialog"
        onClose={restoreDialogFocus}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            closeBoardsDialog()
          }
        }}
        ref={boardsDialog}
      >
        <div className="sample-dialog__body">
          <div className="sample-dialog__header">
            <h2 id="boards-dialog-title">
              {t.boardsTitle}{' '}
              <span className="boards-dialog__count">{t.boardCount(boards.length, MAX_BOARDS)}</span>
            </h2>
            <button
              aria-label={t.cancel}
              className="sample-dialog__close"
              onClick={closeBoardsDialog}
              title={t.cancel}
              type="button"
            >
              <X aria-hidden="true" size={16} />
            </button>
          </div>
          <p className="sample-dialog__intro" id="boards-dialog-intro">
            {t.boardsIntro(MAX_BOARDS)}
          </p>

          <button
            aria-describedby={atBoardLimit ? 'boards-limit' : undefined}
            className="banner-button banner-button--primary boards-dialog__new"
            disabled={atBoardLimit}
            onClick={createNewBoard}
            type="button"
          >
            <Plus aria-hidden="true" size={15} />
            {t.newBoard}
          </button>
          {atBoardLimit && (
            <p className="sample-dialog__note" id="boards-limit">
              {t.boardLimit(MAX_BOARDS)}
            </p>
          )}

          <ul aria-label={t.boardListLabel} className="board-list">
            {boards.map((board) => {
              const isCurrent = board.id === currentBoard.id
              const updatedOn = new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : language, {
                dateStyle: 'medium',
              }).format(new Date(board.updatedAt))
              return (
                <li key={board.id}>
                  <button
                    aria-current={isCurrent ? 'true' : undefined}
                    className={`board-list__item ${isCurrent ? 'is-current' : ''}`}
                    data-board-id={board.id}
                    onClick={() => switchBoard(board.id)}
                    type="button"
                  >
                    <span className="board-list__name">{board.name}</span>
                    {isCurrent && (
                      <span aria-hidden="true" className="board-list__badge">
                        {t.currentBoardBadge}
                      </span>
                    )}
                    <span className="board-list__summary">
                      {t.boardSummary(getProgress(board.cells).progress, updatedOn)}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>

          <section aria-labelledby="boards-current-title" className="boards-dialog__current">
            <h3 id="boards-current-title">{t.currentBoardSection}</h3>
            <label className="boards-dialog__field">
              <span>{t.boardNameLabel}</span>
              <input
                maxLength={MAX_BOARD_NAME_LENGTH}
                onBlur={renameCurrentBoard}
                onChange={(event) => setNameDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    renameCurrentBoard()
                  }
                }}
                ref={boardNameInput}
                type="text"
                value={nameDraft ?? currentBoard.name}
              />
            </label>
            <div className="boards-dialog__actions">
              <button
                aria-describedby={atBoardLimit ? 'boards-limit' : undefined}
                className="banner-button"
                disabled={atBoardLimit}
                onClick={duplicateCurrentBoard}
                type="button"
              >
                <Copy aria-hidden="true" size={14} />
                {t.duplicateBoard}
              </button>
              <button className="banner-button" onClick={downloadCurrentBoardBackup} type="button">
                <Download aria-hidden="true" size={14} />
                {t.exportBoard}
              </button>
              <button
                aria-describedby={boards.length <= 1 ? 'boards-last' : undefined}
                className="banner-button banner-button--danger"
                disabled={boards.length <= 1}
                onClick={deleteCurrentBoard}
                type="button"
              >
                <Trash2 aria-hidden="true" size={14} />
                {t.deleteBoard}
              </button>
            </div>
            {boards.length <= 1 && (
              <p className="sample-dialog__note" id="boards-last">
                {t.lastBoardHint}
              </p>
            )}
          </section>

          <p className="visually-hidden" role="status">
            {boardsMessage}
          </p>
        </div>
      </dialog>

      {renderPrintSheet()}

      <footer className="page-footer">
        <span className="footer-message">{t.footerMessage}</span>
        <div className="footer-end">
          <a
            className="footer-support"
            href={
              language === 'ko'
                ? 'https://ctee.kr/place/veriquest'
                : 'https://ko-fi.com/veriquest'
            }
            rel="noopener noreferrer"
            target="_blank"
          >
            <Coffee aria-hidden="true" size={14} />
            <span>{t.footerSupport}</span>
            <span className="visually-hidden"> ({t.footerNewTab})</span>
          </a>
          <div className="footer-maker">
            <span className="footer-brand">{t.footerMadeBy}</span>
            <nav aria-label={t.footerLinksLabel} className="footer-social">
              {SOCIAL_LINKS.map(({ key, href, Icon }) => {
                const label = t[key]
                return (
                  <a
                    aria-label={`${label} (${t.footerNewTab})`}
                    className="footer-social__link"
                    href={href}
                    key={key}
                    rel="noopener noreferrer"
                    target="_blank"
                    title={label}
                  >
                    <Icon aria-hidden="true" size={15} />
                  </a>
                )
              })}
            </nav>
          </div>
        </div>
      </footer>
    </main>
  )
}

export default App
