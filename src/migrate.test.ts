import { describe, expect, it } from 'vitest'
import { CENTER_CELL, createInitialCells, type BoardCell } from './board'
import { buildBackup, createBoard, parseBackupFile, type AppData } from './boards'
import {
  MIGRATE_HASH_PREFIX,
  NEW_ORIGIN,
  decodeMigration,
  encodeMigration,
  forwardUrl,
  isOldHost,
  isStandaloneApp,
  migrationUrl,
  movedFingerprint,
  shouldForwardFromOldHost,
  splitForwardHash,
  withoutExistingBoards,
} from './migrate'

function cellsWith(entries: Record<number, Partial<BoardCell>>) {
  const cells = createInitialCells()
  for (const [index, cell] of Object.entries(entries)) {
    cells[Number(index)] = { ...cells[Number(index)], ...cell }
  }
  return cells
}

function sampleData(): AppData {
  const first = { ...createBoard('건강', cellsWith({ [CENTER_CELL]: { text: '건강 🏃' } }), 1), id: 'a' }
  const second = { ...createBoard('공부', cellsWith({ 0: { text: '책 읽기', done: true } }), 2), id: 'b' }
  return { boards: [first, second], currentBoardId: 'b', theme: 'dark', colorTheme: 'winter', language: 'ko' }
}

describe('새 주소 이사 (#53)', () => {
  it('옛 주소만 알아본다', () => {
    expect(isOldHost('ninegrid.veriquest.workers.dev')).toBe(true)
    expect(isOldHost('abc123-ninegrid.veriquest.workers.dev')).toBe(false)
    expect(isOldHost('ninegrid.veriquest.kr')).toBe(false)
    expect(isOldHost('localhost')).toBe(false)
  })

  it('넘긴 보드를 그대로 다시 읽는다 (한글·이모지·테마·언어 포함)', async () => {
    const data = sampleData()
    const payload = await encodeMigration(buildBackup(data, 'all'))
    const url = migrationUrl(payload)
    expect(url.startsWith(`${NEW_ORIGIN}/${MIGRATE_HASH_PREFIX}`)).toBe(true)
    expect(payload).toMatch(/^[a-zA-Z0-9_-]+$/)

    const decoded = await decodeMigration(new URL(url).hash)
    expect(decoded).toEqual(parseBackupFile(buildBackup(data, 'all')))
    expect(decoded?.boards).toHaveLength(2)
    expect(decoded?.currentIndex).toBe(1)
    expect(decoded?.colorTheme).toBe('winter')
  })

  it('압축하지 않은 값도 읽는다', async () => {
    const json = JSON.stringify(buildBackup(sampleData(), 'all'))
    const bytes = new TextEncoder().encode(json)
    const base64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const decoded = await decodeMigration(`${MIGRATE_HASH_PREFIX}j${base64}`)
    expect(decoded?.boards).toHaveLength(2)
  })

  it('이사 값이 아니거나 망가진 값은 null', async () => {
    expect(await decodeMigration('')).toBeNull()
    expect(await decodeMigration('#main')).toBeNull()
    expect(await decodeMigration(`${MIGRATE_HASH_PREFIX}zabc`)).toBeNull()
    expect(await decodeMigration(`${MIGRATE_HASH_PREFIX}x123`)).toBeNull()
    const notBackup = btoa(JSON.stringify({ hello: 1 }))
    expect(await decodeMigration(`${MIGRATE_HASH_PREFIX}j${notBackup}`)).toBeNull()
  })

  it('이미 있는 보드는 다시 넣지 않는다', () => {
    const data = sampleData()
    const backup = parseBackupFile(buildBackup(data, 'all'))!
    expect(withoutExistingBoards(backup, data.boards).boards).toHaveLength(0)

    const fresh = withoutExistingBoards(backup, [data.boards[0]])
    expect(fresh.boards.map((board) => board.name)).toEqual(['공부'])
    expect(fresh.currentIndex).toBe(0)

    // 이름이 같아도 칸이 다르면 다른 보드
    const edited = { ...data.boards[1], cells: createInitialCells() }
    expect(withoutExistingBoards(backup, [data.boards[0], edited]).boards).toHaveLength(1)
  })
})

describe('이사한 뒤 옛 주소를 다시 열 때 (#61)', () => {
  it('보드 이름·칸이 같으면 지문이 같고, 진척 기록은 보지 않는다', () => {
    const data = sampleData()
    const fingerprint = movedFingerprint(data.boards)
    const withHistory = data.boards.map((board) => ({
      ...board,
      history: [{ date: '2026-12-09', progress: 50 }],
    }))
    expect(movedFingerprint(withHistory as unknown as typeof data.boards)).toBe(fingerprint)
    const renamed = [{ ...data.boards[0], name: '운동' }, data.boards[1]]
    expect(movedFingerprint(renamed)).not.toBe(fingerprint)
    const edited = [data.boards[0], { ...data.boards[1], cells: cellsWith({ 0: { text: '책 읽기', done: false } }) }]
    expect(movedFingerprint(edited)).not.toBe(fingerprint)
  })

  it('이사한 뒤 보드가 그대로일 때만 새 주소로 바로 보낸다', () => {
    const boards = sampleData().boards
    const moved = movedFingerprint(boards)
    expect(shouldForwardFromOldHost(boards, moved, '')).toBe(true)
    // 이사한 적이 없으면 안내를 보여 준다.
    expect(shouldForwardFromOldHost(boards, null, '')).toBe(false)
    // 이사한 뒤 옛 주소에서 고쳤으면 안내를 보여 준다.
    const edited = [{ ...boards[0], name: '운동' }, boards[1]]
    expect(shouldForwardFromOldHost(edited, moved, '')).toBe(false)
    // ?stay 를 붙이면 머무른다.
    expect(shouldForwardFromOldHost(boards, moved, '?stay')).toBe(false)
    // 빈 보드는 이사한 적이 없어도 보낸다. (#53)
    const empty = [{ ...boards[0], cells: createInitialCells() }]
    expect(shouldForwardFromOldHost(empty, null, '')).toBe(true)
    expect(shouldForwardFromOldHost(empty, null, '?stay')).toBe(false)
  })

  it('옛 앱 표시를 붙여 넘기고 새 주소에서 나눈다', async () => {
    expect(forwardUrl(null, false)).toBe(`${NEW_ORIGIN}/`)
    expect(forwardUrl(null, true)).toBe(`${NEW_ORIGIN}/#old-app`)
    expect(splitForwardHash('#old-app')).toEqual({ migrateHash: '', fromOldApp: true })
    expect(splitForwardHash('')).toEqual({ migrateHash: '', fromOldApp: false })

    const data = sampleData()
    const payload = await encodeMigration(buildBackup(data, 'all'))
    expect(forwardUrl(payload, false)).toBe(migrationUrl(payload))
    const { migrateHash, fromOldApp } = splitForwardHash(new URL(forwardUrl(payload, true)).hash)
    expect(fromOldApp).toBe(true)
    expect(await decodeMigration(migrateHash)).toEqual(parseBackupFile(buildBackup(data, 'all')))
    expect(splitForwardHash(new URL(migrationUrl(payload)).hash).fromOldApp).toBe(false)
  })

  it('홈 화면 앱으로 열었는지 알아본다', () => {
    const fakeWindow = (standalone: boolean | undefined, displayMode: boolean) =>
      ({
        navigator: { standalone },
        matchMedia: () => ({ matches: displayMode }),
      }) as unknown as Window
    expect(isStandaloneApp(fakeWindow(true, false))).toBe(true)
    expect(isStandaloneApp(fakeWindow(undefined, true))).toBe(true)
    expect(isStandaloneApp(fakeWindow(false, false))).toBe(false)
  })
})
