import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ConnectorDatabase } from '../../src/host/db/database.ts'
import { ConnectorStore } from '../../src/host/store.ts'

async function tempStore(): Promise<{ store: ConnectorStore; db: ConnectorDatabase; dir: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-connector-db-'))
  const db = new ConnectorDatabase(join(dir, 'connector.db'))
  const store = new ConnectorStore(join(dir, 'state.json'), db)
  await store.load()
  return { store, db, dir }
}

describe('连接器数据库', () => {
  it('安装/卸载技能写入事件表，并同步 artifacts', async () => {
    const { store, db } = await tempStore()
    const artifact = {
      ref: { sourceId: 'skillhub', kind: 'skill' as const, id: 'demo-skill' },
      kind: 'skill' as const,
      name: 'demo-skill',
      sourceId: 'skillhub',
      version: '1.0.0',
      path: '/tmp/demo-skill',
      installedAt: Date.now(),
    }
    await store.upsertInstalled(artifact)
    let events = await db.db.selectFrom('install_events').selectAll().execute()
    expect(events.some(event => event.action === 'install' && event.resource_kind === 'skill')).toBe(true)
    await store.removeInstalled(artifact.ref)
    events = await db.db.selectFrom('install_events').selectAll().execute()
    expect(events.some(event => event.action === 'uninstall' && event.resource_id === 'demo-skill')).toBe(true)
    const artifacts = await db.db.selectFrom('artifacts').selectAll().execute()
    expect(artifacts.length).toBe(0)
    await db.destroy()
  })

  it('凭据元数据写入数据库', async () => {
    const { store, db } = await tempStore()
    await store.recordCredentialRef('DEMO_TOKEN', 'demo', 'bearer', '令牌')
    expect((await db.db.selectFrom('credential_refs').selectAll().execute())[0]?.ref).toBe('DEMO_TOKEN')
    await db.destroy()
  })
})
