---
type: C4 Component
title: host
status: stable
groma:
  id: account-login-relay
  parent: fnos-settings-plugin
  code:
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/account-login-relay.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/agent-skills.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/authorized-directories.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/dependency-repair-routes.ts
      symbol: registerDependencyRepairRoutes
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/dependency-repair.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/gateway-proxy-detect.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/gateway-proxy-routes.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/installed-plugins.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/local-web-restart.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/npm-mirror.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/outbound-proxy-env.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/outbound-proxy-routes.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/plugin-index-sources.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/plugin-install.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/plugin-manager.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/plugin-toggle.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/plugin-updates.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/presented-open.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/runtime-log-file.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/runtime-logs.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/runtime-processes.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/runtime-status-routes.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/runtime-status.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/sse.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/static-assets.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/theme-bootstrap.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/web-actions-routes.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/web-config-routes.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/host/workspace-changes-cache.ts
---
