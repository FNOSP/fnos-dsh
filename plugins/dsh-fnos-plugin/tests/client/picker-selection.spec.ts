import { describe, expect, it } from 'vitest'
import { isPickerEntrySelectable, normalizeAllowedExtensions } from '../../src/client/input-references/picker-selection.ts'
import { applyPickerSelection, toTreeNode } from '../../src/client/input-references/picker-tree.ts'
import type { AuthorizedEntry } from '../../src/contracts/authorized-directories-contract.ts'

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

  it('只选文件夹时过滤文件并保留目录，嵌套子节点同样过滤', () => {
    const entries: AuthorizedEntry[] = [
      { kind: 'directory', path: '/vol1/certs', semanticPath: '存储/certs' },
      { kind: 'file', path: '/vol1/certs/server.pem', semanticPath: '存储/certs/server.pem' },
      { kind: 'directory', path: '/vol1/certs/nested', semanticPath: '存储/certs/nested' },
      { kind: 'file', path: '/vol1/certs/nested/private.key', semanticPath: '存储/certs/nested/private.key' },
      { kind: 'file', path: '/vol1/readme.txt', semanticPath: '存储/readme.txt' },
    ]
    const byPath = new Map(entries.map(entry => [entry.path, entry]))
    const tree = [
      toTreeNode(entries[0]!, null),
      toTreeNode(entries[4]!, null),
    ]
    tree[0] = {
      ...tree[0]!,
      children: [
        toTreeNode(entries[1]!, null),
        toTreeNode(entries[2]!, null),
      ],
    }
    tree[0]!.children![1] = { ...tree[0]!.children![1]!, children: [toTreeNode(entries[3]!, null)] }
    const filtered = applyPickerSelection(tree, byPath, 'folder', [])
    expect(filtered.map(node => node.key)).toEqual(['/vol1/certs'])
    expect(filtered[0]?.disabled).toBeUndefined()
    expect(filtered[0]?.children?.map(node => node.key)).toEqual(['/vol1/certs/nested'])
    expect(filtered[0]?.children?.[0]?.children).toEqual([])
  })

  it('只选文件时目录保留且不带 disabled，后缀不匹配的文件才禁用', () => {
    const entries: AuthorizedEntry[] = [
      { kind: 'directory', path: '/vol1/certs', semanticPath: '存储/certs' },
      { kind: 'file', path: '/vol1/certs/server.pem', semanticPath: '存储/certs/server.pem' },
      { kind: 'file', path: '/vol1/certs/server.key', semanticPath: '存储/certs/server.key' },
      { kind: 'file', path: '/vol1/certs/readme.txt', semanticPath: '存储/certs/readme.txt' },
    ]
    const byPath = new Map(entries.map(entry => [entry.path, entry]))
    const tree = [{
      ...toTreeNode(entries[0]!, null),
      children: entries.slice(1).map(entry => toTreeNode(entry, null)),
    }]
    const filtered = applyPickerSelection(tree, byPath, 'file', ['.pem', '.crt', '.cer'])
    // 目录仍可展开/收起：节点自身不能带 disabled（展开图标样式与点击都依赖这一点）。
    expect(filtered[0]?.disabled).toBeUndefined()
    expect(filtered[0]?.isLeaf).toBe(false)
    expect(filtered[0]?.children?.map(node => [node.key, node.disabled === true])).toEqual([
      ['/vol1/certs/server.pem', false],
      ['/vol1/certs/server.key', true],
      ['/vol1/certs/readme.txt', true],
    ])
  })

  it('双向选择不因文件夹类型而过滤任何条目', () => {
    const entries: AuthorizedEntry[] = [
      { kind: 'directory', path: '/vol1/certs', semanticPath: '存储/certs' },
      { kind: 'file', path: '/vol1/certs/readme.txt', semanticPath: '存储/certs/readme.txt' },
    ]
    const byPath = new Map(entries.map(entry => [entry.path, entry]))
    const filtered = applyPickerSelection(entries.map(entry => toTreeNode(entry, null)), byPath, 'both', [])
    expect(filtered.map(node => node.key)).toEqual(['/vol1/certs', '/vol1/certs/readme.txt'])
    expect(filtered.every(node => node.disabled === undefined)).toBe(true)
  })
})
