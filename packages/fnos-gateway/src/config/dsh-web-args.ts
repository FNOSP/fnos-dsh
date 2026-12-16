/** Options used to start the DSH web profile behind the fnOS gateway. */
export interface DshWebArgsOptions {
  /** Address exposed by the upstream DSH web server. */
  host: string
  /** Port exposed by the upstream DSH web server. */
  port: number
  /** Browser authorities trusted by DSH, forwarded one at a time. */
  trustedHosts: readonly string[]
  /** Advertised public HTTP(S) root (`--public-url`); grants no trust. */
  publicUrl?: string | undefined
  /** Whether the listener serves HTTPS with the managed certificate pair. */
  tls?: boolean | undefined
  /** Certificate chain file (PEM) when TLS is enabled. */
  tlsCert?: string | undefined
  /** Unencrypted private key file (PEM) when TLS is enabled. */
  tlsKey?: string | undefined
}

/**
 * Build the DSH web command without opening a browser from the fnOS service.
 *
 * 支持上游 `dsh-web-app` 的全部用户可配启动参数：`--host`、`--port`、
 * `--trusted-host`（可重复）、`--public-url` 与成对的 `--tls-cert`/`--tls-key`。
 * `--no-open` 固定传递（NAS 守护进程不允许弹出浏览器），不暴露为用户配置。
 * TLS 仅在证书与私钥路径同时存在时加入，避免生成上游会拒绝的半个参数。
 */
export function buildDshWebArgs({ host, port, trustedHosts, publicUrl, tls, tlsCert, tlsKey }: DshWebArgsOptions): string[] {
  const args = ['web', '--no-open', '--host', host, '--port', String(port)]
  for (const trustedHost of trustedHosts) args.push('--trusted-host', trustedHost)
  if (publicUrl !== undefined && publicUrl !== '') args.push('--public-url', publicUrl)
  if (tls === true && tlsCert !== undefined && tlsCert !== '' && tlsKey !== undefined && tlsKey !== '') {
    args.push('--tls-cert', tlsCert, '--tls-key', tlsKey)
  }
  return args
}
