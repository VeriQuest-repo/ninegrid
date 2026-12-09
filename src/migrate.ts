// 새 주소 이사 (#53)
// 보드는 localStorage에 주소(origin)별로 저장되므로, 옛 주소(workers.dev)의 보드는 새 주소에서 보이지 않는다.
// 옛 주소에서 전체 백업과 같은 내용을 새 주소의 # 뒤에 담아 넘긴다. # 뒤는 서버로 보내지 않는다.
// React에 의존하지 않고 src/migrate.test.ts로 동작을 고정한다.
import type { BoardRecord, ParsedBackup } from './boards'
import { anyBoardHasContent, parseBackupFile } from './boards'

export const OLD_HOST = 'ninegrid.veriquest.workers.dev'
export const NEW_ORIGIN = 'https://ninegrid.veriquest.kr'
export const NEW_HOST = 'ninegrid.veriquest.kr'
export const MIGRATE_HASH_PREFIX = '#migrate='

// 압축한 값은 'z', 압축하지 못한 브라우저에서 만든 값은 'j'로 시작한다.
const COMPRESSED = 'z'
const PLAIN = 'j'

export function isOldHost(hostname: string) {
  return hostname === OLD_HOST
}

function toBase64Url(bytes: Uint8Array) {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value: string) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

async function pipeBytes(bytes: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const piped = new Blob([bytes as BlobPart]).stream().pipeThrough(stream)
  return new Uint8Array(await new Response(piped).arrayBuffer())
}

// 백업 객체(buildBackup의 결과)를 # 뒤에 넣을 문자열로 만든다.
export async function encodeMigration(backup: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(backup))
  if (typeof CompressionStream === 'function') {
    try {
      return COMPRESSED + toBase64Url(await pipeBytes(bytes, new CompressionStream('deflate-raw')))
    } catch {
      // 압축하지 못하면 그대로 넘긴다.
    }
  }
  return PLAIN + toBase64Url(bytes)
}

// 주소의 # 부분에서 넘겨받은 백업을 읽는다. 이사 값이 아니거나 형식이 틀리면 null
export async function decodeMigration(hash: string): Promise<ParsedBackup | null> {
  if (!hash.startsWith(MIGRATE_HASH_PREFIX)) {
    return null
  }
  const value = hash.slice(MIGRATE_HASH_PREFIX.length)
  try {
    let bytes = fromBase64Url(value.slice(1))
    if (value.startsWith(COMPRESSED)) {
      if (typeof DecompressionStream !== 'function') {
        return null
      }
      bytes = await pipeBytes(bytes, new DecompressionStream('deflate-raw'))
    } else if (!value.startsWith(PLAIN)) {
      return null
    }
    return parseBackupFile(JSON.parse(new TextDecoder().decode(bytes)))
  } catch {
    return null
  }
}

export function migrationUrl(payload: string) {
  return forwardUrl(payload, false)
}

function sameBoard(
  a: { name: string | null; cells: BoardRecord['cells'] },
  b: BoardRecord,
) {
  return (a.name === null || a.name === b.name) && JSON.stringify(a.cells) === JSON.stringify(b.cells)
}

// 이미 있는 보드와 이름·칸이 같은 보드는 빼서, 버튼을 두 번 눌러도 같은 보드가 두 번 들어가지 않게 한다.
export function withoutExistingBoards(backup: ParsedBackup, existing: BoardRecord[]): ParsedBackup {
  const boards = backup.boards.filter(
    (incoming) => !existing.some((board) => sameBoard(incoming, board)),
  )
  const current = backup.boards[backup.currentIndex]
  return {
    ...backup,
    boards,
    currentIndex: Math.max(0, boards.indexOf(current)),
  }
}

// ---- 이사한 뒤 옛 주소를 다시 열었을 때 (#61) ----
// 옛 주소에서 설치한 홈 화면 앱(PWA)은 시작 주소가 옛 주소라, 새 주소로 넘어간 뒤에도
// iOS가 앱을 다시 띄우면(파일 저장 창을 거친 뒤 등) 옛 주소로 열린다.
// 이사할 때 넘긴 보드의 지문을 옛 주소에 남겨 두고, 옛 주소의 보드가 그대로면 바로 새 주소로 보낸다.
// 이사한 뒤 옛 주소에서 보드를 고쳤으면 지문이 달라지므로 지금처럼 이사 안내를 보여 준다.

// 옛 주소의 localStorage에만 생기는 키. 값은 movedFingerprint의 결과
export const MOVED_KEY = 'ninegrid-moved-v1'
// 옛 주소에서 설치한 앱으로 열었다는 표시. # 뒤에 붙여 새 주소로 넘긴다.
export const FROM_OLD_APP = 'old-app'
const FROM_OLD_APP_SUFFIX = `&${FROM_OLD_APP}`
// 옛 주소에 머무르고 싶을 때(문의 대응용) 주소 뒤에 ?stay 를 붙이면 자동으로 넘기지 않는다.
const STAY_PARAM = 'stay'

// 보드 이름과 칸만 본다. 진척 기록·시각은 열기만 해도 바뀔 수 있어 넣지 않는다.
export function movedFingerprint(boards: Pick<BoardRecord, 'name' | 'cells'>[]) {
  const text = JSON.stringify(boards.map((board) => [board.name, board.cells]))
  // FNV-1a 32비트. 내용 비교용이며 보안 용도가 아니다.
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return `${text.length.toString(36)}-${(hash >>> 0).toString(36)}`
}

// 옛 주소를 열었을 때 새 주소로 바로 보낼지
// - 보드에 쓴 내용이 없으면 옮길 것이 없으므로 보낸다. (#53)
// - 이사한 뒤 보드가 그대로면 이미 옮겼으므로 보낸다. (#61)
export function shouldForwardFromOldHost(
  boards: BoardRecord[],
  movedValue: string | null,
  search: string,
) {
  if (new URLSearchParams(search).has(STAY_PARAM)) {
    return false
  }
  if (!anyBoardHasContent(boards)) {
    return true
  }
  return movedValue !== null && movedValue === movedFingerprint(boards)
}

// 옛 주소에서 새 주소로 넘길 때의 # 뒤 값
// - payload가 있으면 '#migrate=<값>', 없으면 '' (보드를 넘기지 않음)
// - 홈 화면 앱으로 열었으면 '&old-app'(값이 없으면 '#old-app')을 붙인다.
export function forwardUrl(payload: string | null, fromApp: boolean) {
  const base = payload === null ? '' : `${MIGRATE_HASH_PREFIX}${payload}`
  const app = fromApp ? (base ? FROM_OLD_APP_SUFFIX : `#${FROM_OLD_APP}`) : ''
  return `${NEW_ORIGIN}/${base}${app}`
}

// 새 주소에서 # 값을 나눈다: 넘겨받은 보드 부분과 옛 앱 표시
export function splitForwardHash(hash: string) {
  if (hash === `#${FROM_OLD_APP}`) {
    return { migrateHash: '', fromOldApp: true }
  }
  if (hash.startsWith(MIGRATE_HASH_PREFIX) && hash.endsWith(FROM_OLD_APP_SUFFIX)) {
    return { migrateHash: hash.slice(0, -FROM_OLD_APP_SUFFIX.length), fromOldApp: true }
  }
  return { migrateHash: hash, fromOldApp: false }
}

// 홈 화면 앱(standalone)으로 열었는지. iOS 사파리는 navigator.standalone을 쓴다.
export function isStandaloneApp(win: Window = window) {
  const iosStandalone = (win.navigator as Navigator & { standalone?: boolean }).standalone === true
  return iosStandalone || win.matchMedia?.('(display-mode: standalone)').matches === true
}
