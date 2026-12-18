import { describe, expect, it } from 'vitest'
import { isPickerEntrySelectable, normalizeAllowedExtensions } from '../../src/client/input-references/picker-selection.ts'

describe('FNOS-072 授权选择器纯规则', () => {
  const dir = { kind: 'directory' as const, path: '/vol1/certs' }
  const files = [
    { kind: 'file' as const, path: '/vol1/certs/server.pem' },
    { kind: 'file' as const, path: '/vol1/certs/server.CRT' },
    { kind: 'file' as const, path: '/vol1/certs/server.key' },
    { kind: 'file' as const, path: '/vol1/certs/readme.txt' },
  ]

  it('文件夹选择类型只允许目录', () => {
    expect(isPickerEntrySelectable(dir, 'folder', [])).toBe(true)
    for (const file of files) expect(isPickerEntrySelectable(file, 'folder', [])).toBe(false)
  })

  it('文件选择类型只允许文件', () => {
    expect(isPickerEntrySelectable(dir, 'file', [])).toBe(false)
    for (const file of files) expect(isPickerEntrySelectable(file, 'file', [])).toBe(true)
  })

  it('两者类型下目录与文件都可选', () => {
    expect(isPickerEntrySelectable(dir, 'both', ['.pem'])).toBe(true)
    expect(isPickerEntrySelectable(files[0]!, 'both', ['.pem'])).toBe(true)
  })

  it('文件后缀过滤大小写不敏感并支持带点/不带点写法', () => {
    const certExtensions = normalizeAllowedExtensions(['.pem', 'CRT', ' cer ', ''])
    expect(certExtensions).toEqual(['.pem', '.crt', '.cer'])
    expect(isPickerEntrySelectable(files[0]!, 'file', certExtensions)).toBe(true)
    expect(isPickerEntrySelectable(files[1]!, 'file', certExtensions)).toBe(true)
    expect(isPickerEntrySelectable(files[2]!, 'file', certExtensions)).toBe(false)
    expect(isPickerEntrySelectable(files[3]!, 'file', certExtensions)).toBe(false)
    const keyExtensions = normalizeAllowedExtensions(['pem', '.key'])
    expect(isPickerEntrySelectable(files[0]!, 'file', keyExtensions)).toBe(true)
    expect(isPickerEntrySelectable(files[2]!, 'file', keyExtensions)).toBe(true)
    expect(isPickerEntrySelectable(files[1]!, 'file', keyExtensions)).toBe(false)
    // 没有后缀约束时任何文件可选。
    expect(isPickerEntrySelectable(files[3]!, 'file', normalizeAllowedExtensions(undefined))).toBe(true)
  })
})
