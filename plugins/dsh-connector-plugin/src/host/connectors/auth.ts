/**
 * 连接器鉴权：把目录条目的 auth 声明映射到 DSH 凭据服务。
 *
 * - 密钥只写 `ctx.credentials`，目录/状态只保存 CredentialRef 名称；
 * - 未挂载 credentials（例如最小组合）时所有字段都视为未配置，安装前会被拒绝；
 * - OAuth2 的 AuthorizationFlow 在后续阶段注册，这里先提供状态查询。
 *
 * @module dsh-connector/host/connectors/auth
 */

export interface CredentialRecordLike {
  kind: 'api-key' | 'grant'
  key?: string
  payload?: unknown
}

export interface CredentialsFace {
  describe(ref: string): Promise<{ configured: boolean; masked?: string }>
  set(ref: string, value: string): Promise<void>
  unset?(ref: string): Promise<void>
  readRecord?(key: string): Promise<CredentialRecordLike | undefined>
  modifyRecord?(key: string, mutate: (current: CredentialRecordLike | undefined) => Promise<CredentialRecordLike | undefined>): Promise<CredentialRecordLike | undefined>
}

export interface ConnectorAuthStatus {
  authorized: boolean
  fields: Array<{ key: string; configured: boolean; masked?: string }>
}

export class ConnectorAuth {
  private face: CredentialsFace | undefined

  attach(face: CredentialsFace): void {
    this.face = face
  }

  detach(): void {
    this.face = undefined
  }

  get available(): boolean {
    return this.face !== undefined
  }

  /** 按字段声明读取授权状态；MCP Registry 等无 ConnectorEntry 的来源也复用。 */
  async statusFor(fields: Array<{ key: string; required: boolean }>): Promise<ConnectorAuthStatus> {
    const face = this.face
    if (face === undefined) {
      return {
        authorized: fields.every(field => !field.required),
        fields: fields.map(field => ({ key: field.key, configured: false })),
      }
    }
    const status = await Promise.all(fields.map(async field => {
      const info: { configured: boolean; masked?: string } = await face.describe(field.key)
        .catch(() => ({ configured: false }))
      return { key: field.key, configured: info.configured, ...(info.masked !== undefined ? { masked: info.masked } : {}) }
    }))
    return {
      authorized: status.every((field, index) => !fields[index]?.required || field.configured),
      fields: status,
    }
  }

  /** 写入一个凭据字段。 */
  async set(key: string, value: string): Promise<void> {
    const face = this.face
    if (face === undefined) throw new Error('DSH 凭据服务不可用')
    await face.set(key, value)
  }

  /** 删除一个凭据字段。 */
  async clear(key: string): Promise<void> {
    await this.face?.unset?.(key)
  }

  /** 读取 OAuth grant 记录（供刷新使用）。 */
  async readRecord(key: string): Promise<CredentialRecordLike | undefined> {
    return await this.face?.readRecord?.(key)
  }

  /** 更新 OAuth grant 记录（供 token 刷新使用）。 */
  async updateRecord(key: string, updater: (current: CredentialRecordLike | undefined) => Promise<CredentialRecordLike | undefined>): Promise<void> {
    if (this.face?.modifyRecord === undefined) throw new Error('DSH 凭据服务不支持记录更新')
    await this.face.modifyRecord(key, updater)
  }
}
