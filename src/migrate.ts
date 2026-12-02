// 새 주소 이사 (#53)
// 보드는 localStorage에 주소(origin)별로 저장되므로, 옛 주소(workers.dev)의 보드는 새 주소에서 보이지 않는다.
// 옛 주소에서 전체 백업과 같은 내용을 새 주소의 # 뒤에 담아 넘긴다. # 뒤는 서버로 보내지 않는다.
// React에 의존하지 않고 src/migrate.test.ts로 동작을 고정한다.
import type { BoardRecord, ParsedBackup } from './boards'
import { parseBackupFile } from './boards'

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
  return `${NEW_ORIGIN}/${MIGRATE_HASH_PREFIX}${payload}`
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
