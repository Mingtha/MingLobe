# MingLobe 自部署定制与维护文档

MingLobe 是基于开源 [LobeHub](https://github.com/lobehub/lobehub) 维护的自部署定制 fork（仓库 `Mingtha/MingLobe`，发布分支 `custom/main`）。本文档记录长期维护所需的定制架构、核心不变量、代码入口、上游升级流程、发版与回退边界，以及已知待处理技术债；通用代码分层、质量检查与验收规范以 [AGENTS.md](AGENTS.md) 为准。

> **保密约定**：本仓库为公开 fork。文档、提交说明、日志与测试输出中禁止包含 `.env` 内容、密码、API Key、会话令牌、私密域名或真实用户数据。

---

## 1. 仓库与发布拓扑

| 项目         | 约定                                                                                                                                                                                                                                                        |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 上游远端     | `origin` → `lobehub/lobehub`（定期同步稳定版 `origin/main`；`canary` 仅作预览参考）                                                                                                                                                                         |
| Fork 远端    | `fork` → `Mingtha/MingLobe`，自部署发布分支为 `custom/main`                                                                                                                                                                                                 |
| 镜像构建     | 推送到 `fork/custom/main` 自动触发 [.github/workflows/build-custom-image.yml](.github/workflows/build-custom-image.yml)，在 GitHub Actions 构建 `linux/amd64` 镜像并发布到 `ghcr.io/mingtha/minglobe`（`latest` 与短 SHA 标签）；部署机不做本地 Docker 构建 |
| 生产部署目录 | 仓库外的 `~/lobehub-deploy`（Compose 服务含 `lobe`、`gateway`、`postgresql`、`redis`、`rustfs`、`searxng` 及可选 ES）                                                                                                                                       |
| 容器网络     | `lobe` 通过 `host.docker.internal:host-gateway` 访问宿主机 Magpie 网关（通常为 `http://host.docker.internal:3425/v1`；Google / Anthropic SDK 会自行拼接对应子路径）                                                                                         |
| 提交规范     | 仅在明确授权时提交、快进推送或部署，不做 force-push；提交消息使用 `gitmoji + type(scope):`，主题和正文用简体中文                                                                                                                                            |

---

## 2. 定制功能全景与核心不变量

当前相对上游的定制集中在以下 **6 个业务域**，后续迭代与合并上游时必须守护各模块的核心不变量：

### 2.1 管理员单点归属、共享供应商权限与成员管理

- **目标**：全站共享由唯一管理员维护的 AI 供应商凭据与模型目录；普通成员仅可使用模型和配置个人推理偏好，不可读取密钥或改写供应商 / 目录配置；注册采用默认拒绝的邮箱 / 域名白名单。
- **核心不变量**：
  - `ADMIN_EMAIL` 为管理员身份唯一事实源（原上游 `AUTH_ALLOWED_EMAILS` 已移除）。容器启动迁移脚本要求 `ADMIN_EMAIL` 非空，并强制将匹配用户设为 `admin`、其余用户降为 `user`。
  - **禁止直接更换 `ADMIN_EMAIL` 当普通配置修改**：当前共享 `ai_providers`、`ai_models` 及 `users.preference.signupAllowlist` 均按管理员 `user_id` 存储，直接换绑会导致旧配置与白名单静默失联，必须先做数据迁移。
  - 个人作用域（`workspaceId IS NULL`）下，所有成员读管理员的供应商与模型配置（覆盖 tRPC 与 OpenAPI `/api/v1/{providers,models,chat}`）；普通成员写操作在 tRPC 与 OpenAPI 双端拦截（仅放行个人推理偏好 `updateAiModelReasoningConfig` 与只读绑定态 `getProviderBindingRuntime`），不暴露解密后的 `keyVaults`（非管理员或受限 API Key 亦隐藏桌面端 `providerBindingAgentTypes`）。
  - 注册白名单存放在管理员 `users.preference.signupAllowlist`，读用户偏好时通过 `omitSignupAllowlist` 剥离；`adminConfig` 路由禁止任何 API Key 调用（含旧版无 scope 与通配 `['*']` 全权限 Key）；被禁用（`banned`）用户的会话、OIDC 令牌和 API Key 均不可继续使用。
  - OAuth Device Flow 刷新令牌在个人作用域下写回管理员记录，并共享站点级 single-flight 键。
- **关键入口**：
  - 身份与启动：[packages/env/src/auth.ts](packages/env/src/auth.ts)、[scripts/migrateServerDB/docker.cjs](scripts/migrateServerDB/docker.cjs)、[packages/database/src/utils/providerConfigOwner.ts](packages/database/src/utils/providerConfigOwner.ts)、[packages/database/src/utils/signupAllowlist.ts](packages/database/src/utils/signupAllowlist.ts)、[src/libs/better-auth/plugins/email-whitelist.ts](src/libs/better-auth/plugins/email-whitelist.ts)、[packages/database/src/models/user.ts](packages/database/src/models/user.ts)
  - 服务端权限与成员管理：[apps/server/src/services/providerConfigAdmin.ts](apps/server/src/services/providerConfigAdmin.ts)、[apps/server/src/services/memberAdmin.ts](apps/server/src/services/memberAdmin.ts)、[apps/server/src/routers/lambda/adminConfig.ts](apps/server/src/routers/lambda/adminConfig.ts)、[apps/server/src/routers/lambda/aiProvider.ts](apps/server/src/routers/lambda/aiProvider.ts)、[apps/server/src/routers/lambda/aiModel.ts](apps/server/src/routers/lambda/aiModel.ts)、[apps/server/src/routers/lambda/oauthDeviceFlow.ts](apps/server/src/routers/lambda/oauthDeviceFlow.ts)、[apps/server/src/services/oauthDeviceFlow/refresh.ts](apps/server/src/services/oauthDeviceFlow/refresh.ts)、[packages/database/src/models/apiKey.ts](packages/database/src/models/apiKey.ts)、[packages/openapi/src/middleware/provider-config-admin.ts](packages/openapi/src/middleware/provider-config-admin.ts)、[packages/openapi/src/routes/providers.route.ts](packages/openapi/src/routes/providers.route.ts)、[packages/openapi/src/routes/models.route.ts](packages/openapi/src/routes/models.route.ts)、[packages/openapi/src/services/provider.service.ts](packages/openapi/src/services/provider.service.ts)、[packages/openapi/src/services/model.service.ts](packages/openapi/src/services/model.service.ts)、[packages/openapi/src/services/chat.service.ts](packages/openapi/src/services/chat.service.ts)
  - 前端与文案：[src/features/AdminConfig/](src/features/AdminConfig/)、[src/features/Settings/members/](src/features/Settings/members/)、[src/features/Settings/provider/index.tsx](src/features/Settings/provider/index.tsx)、[src/routes/(mobile)/settings/provider/\_layout/index.tsx](<src/routes/(mobile)/settings/provider/_layout/index.tsx>)、[packages/locales/src/default/setting.ts](packages/locales/src/default/setting.ts)、[locales/en-US/setting.json](locales/en-US/setting.json)、[locales/zh-CN/setting.json](locales/zh-CN/setting.json)

### 2.2 全量服务端模型执行与默认无内置目录

- **目标**：消除浏览器直连与客户端 LLM Relay，所有供应商请求统一从服务端容器发出；未显式配置 `*_MODEL_LIST` 时默认采用 `-all`（不预填内置模型），仅展示管理员同步的可用目录，并隐藏首页新模型快捷入口。
- **核心不变量**：
  - `isProviderFetchOnClient` 恒返回 `false`；`resolveLlmExecutionSite` 恒返回 `{ site: 'server' }`；设置页移除 `fetchOnClient` 开关。
  - 所有配置的供应商端点（包括宿主机网关或本地服务）必须从 LobeHub 容器内可达。
- **关键入口**：
  - [packages/model-bank/src/modelProviders/index.ts](packages/model-bank/src/modelProviders/index.ts)、[apps/server/src/globalConfig/serverFetchOnClient.ts](apps/server/src/globalConfig/serverFetchOnClient.ts)、[apps/server/src/globalConfig/genServerAiProviderConfig.ts](apps/server/src/globalConfig/genServerAiProviderConfig.ts)、[apps/server/src/modules/AgentRuntime/llmRelay/resolveLlmExecutionSite.ts](apps/server/src/modules/AgentRuntime/llmRelay/resolveLlmExecutionSite.ts)、[src/features/Settings/provider/features/ProviderConfig/index.tsx](src/features/Settings/provider/features/ProviderConfig/index.tsx)、[src/features/Home/index.tsx](src/features/Home/index.tsx)

### 2.3 服务端原子目录同步与快照完整性保护

- **目标**：「获取模型列表」由服务端拉取当前供应商的完整快照，安全执行增改并清理已下线的远端模型；超时、报错或残缺分页绝不能误删已有模型。
- **核心不变量**：
  - 仅 `aiModel.syncProviderModels`（需 `ai_model:update` + `ai_model:delete` + 管理员权限）具备远端模型清理能力；CLI 侧 `batchUpdateAiModels` 仍为显式批量增改，不可作为清理入口。
  - 同一供应商的同步、清理和删除（含 tRPC 与 OpenAPI 删除入口）通过 PostgreSQL 事务级咨询锁（`pg_try_advisory_xact_lock` / `pg_advisory_xact_lock`）串行化；服务端拉取设置 30 秒超时并向下游透传 `ModelListOptions({ requireComplete: true, markComplete, signal })`。
  - 同步保留管理员已配置的启用状态、手动 / 内置模型、其他供应商 / 工作区数据以及用户推理偏好（存在 `config.chatConfig` 时清理阶段仅降级清理远端状态而不丢弃偏好）。
  - 核心渠道在 `requireComplete: true` 下开启完整分页与结构校验（Anthropic 完整 `after_id` 翻页与游标防环；NewAPI 校验模型数组与价格目录；GitHub Copilot / OpenAI 兼容 / Google / Fal / OpenRouter / OpenCode Coding Plan 均校验完整性）；仅当适配器显式回调 `markComplete()` 确认快照完整时才执行远端清理，仅返回样本搜索或未确认完整性的渠道（如 Replicate）仅增改不清理。
- **关键入口**：
  - 同步主链：[src/store/aiInfra/slices/aiModel/action.ts](src/store/aiInfra/slices/aiModel/action.ts) → [src/services/aiModel/index.ts](src/services/aiModel/index.ts) → [apps/server/src/routers/lambda/aiModel.ts](apps/server/src/routers/lambda/aiModel.ts) → [packages/database/src/models/aiModel.ts](packages/database/src/models/aiModel.ts)、[packages/database/src/utils/remoteModelCatalog.ts](packages/database/src/utils/remoteModelCatalog.ts)、[packages/database/src/utils/deduplicateRemoteModels.ts](packages/database/src/utils/deduplicateRemoteModels.ts)
  - 完整性透传：[packages/model-runtime/src/types/model.ts](packages/model-runtime/src/types/model.ts)、[packages/model-runtime/src/core/BaseAI.ts](packages/model-runtime/src/core/BaseAI.ts)、[packages/model-runtime/src/core/ModelRuntime.ts](packages/model-runtime/src/core/ModelRuntime.ts)、[packages/model-runtime/src/core/RouterRuntime/createRuntime.ts](packages/model-runtime/src/core/RouterRuntime/createRuntime.ts)、[packages/model-runtime/src/core/anthropicCompatible/index.ts](packages/model-runtime/src/core/anthropicCompatible/index.ts)、[packages/model-runtime/src/core/openaiCompatible/models.ts](packages/model-runtime/src/core/openaiCompatible/models.ts)、[packages/model-runtime/src/providers/](packages/model-runtime/src/providers/)

### 2.4 Magpie 网关元数据、模型卡匹配与参数过滤

- **目标**：区分 “网关路由能力” 与 “厂商模型规格”，支持带前缀 / 别名的网关模型准确匹配 `model-bank` 模型卡，且前后端与服务端 Agent 运行时对可用扩展参数保持同一口径。
- **核心不变量**：
  - **网关显式值优先（含 `false`）**，`model-bank` 仅补确定的缺项；绝不用供应商官方参考价冒充网关报价（含目录展示与生图用量计费），不猜测未知变体、费率或参数。
  - **规范 ID 仅用于匹配模型卡，不改写实际请求 ID**（如 `fastai/deepseek-v4.1-flash-1017` 匹配 `deepseek-flash`）。
  - **Magpie 专用渠道**请求 `/v1/models?kind=all`（不给其他供应商附加该参数）：支持导入对话、生图与嵌入（`kind: 'embedding'`）三类模型；原生生图 / 嵌入与聊天重名时保留原 ID（不额外派生 `:image`）；未声明 `image-edit` 时不显示参考图；纯编辑 / 视频不作为当前专用导入条目。Google 渠道检测到 ` via magpie` 时补拉同源 `/v1/models`。
  - **统一能力与扩展参数过滤**：前端读时（`aiInfra`）、服务端上下文推导（`serverCallLlmContextHints`、`Mecha/ModelParams`、`toolDiscovery`）共用 `resolveGatewayExtendParams`，基于 `settings.gatewayExtendParams` 过滤生效控件；服务端工具发现与 `isCanUseFC` 同样优先遵循数据库模型行显式的 `abilities.functionCall`（含 `false`）；Magpie 刷新同步更新 `disabledParams`、`gatewayExtendParams`、`reasoningLevels`，同时保留管理员编辑的其他 `settings`。
  - 核对最大输出值时需同时关注导入值、`config.remoteMaxOutput` 与读时合并结果；网关声明的推理档位（如 `ultra`）可落库保留，但实际展示仍取决于前端控件支持范围。
- **关键入口**：
  - 模型库与匹配：[packages/model-bank/src/modelIdMatch.ts](packages/model-bank/src/modelIdMatch.ts)、[packages/model-bank/src/types/aiModel.ts](packages/model-bank/src/types/aiModel.ts)、[packages/model-bank/src/aiModels/google/gemini4Hydrogen.ts](packages/model-bank/src/aiModels/google/gemini4Hydrogen.ts)、[packages/model-bank/src/aiModels/google/index.ts](packages/model-bank/src/aiModels/google/index.ts)
  - 解析与渠道：[packages/model-runtime/src/providers/magpie/index.ts](packages/model-runtime/src/providers/magpie/index.ts)、[packages/model-runtime/src/providers/magpie/catalogMetadata.ts](packages/model-runtime/src/providers/magpie/catalogMetadata.ts)、[packages/model-runtime/src/providers/google/index.ts](packages/model-runtime/src/providers/google/index.ts)、[packages/model-runtime/src/providers/anthropic/modelId.ts](packages/model-runtime/src/providers/anthropic/modelId.ts)、[packages/model-runtime/src/utils/modelParse.ts](packages/model-runtime/src/utils/modelParse.ts)、[packages/model-runtime/src/utils/getFallbackModelProperty.ts](packages/model-runtime/src/utils/getFallbackModelProperty.ts)
  - 读时与运行时消费：[packages/database/src/repositories/aiInfra/index.ts](packages/database/src/repositories/aiInfra/index.ts)、[packages/mecha/src/modelParams/resolveModelParams.ts](packages/mecha/src/modelParams/resolveModelParams.ts)、[apps/server/src/modules/AgentRuntime/resolveModelMediaCapabilities.ts](apps/server/src/modules/AgentRuntime/resolveModelMediaCapabilities.ts)、[apps/server/src/modules/AgentRuntime/adapters/serverCallLlmContextHints.ts](apps/server/src/modules/AgentRuntime/adapters/serverCallLlmContextHints.ts)、[apps/server/src/modules/Mecha/ModelParams/providers.ts](apps/server/src/modules/Mecha/ModelParams/providers.ts)、[apps/server/src/services/aiAgent/pipeline/toolDiscovery/modelFacts.ts](apps/server/src/services/aiAgent/pipeline/toolDiscovery/modelFacts.ts)

### 2.5 兼容协议与生图用量热修复

- **目标**：修复兼容网关在生图响应与向量化接口上的协议差异。
- **核心不变量**：
  - Nano Banana / Magpie 生图响应可能返回图片和 token 总量但省略 `input_tokens_details` / `output_tokens_details`：照常交付图片和总 token 量，不将未知明细填成 `0` 或按错误模态估价（注：Google AI Studio 的 `IMAGE_RECITATION` 属上游内容拒绝，与用量解析无关）。
  - OpenAI 兼容 `embeddings.create` 暂不传 `user` 字段以兼容 Gemini OpenAI 兼容端点。
- **关键入口**：
  - [packages/model-runtime/src/core/usageConverters/openai.ts](packages/model-runtime/src/core/usageConverters/openai.ts)、[packages/model-runtime/src/core/openaiCompatible/createImage.ts](packages/model-runtime/src/core/openaiCompatible/createImage.ts)、[packages/model-runtime/src/core/openaiCompatible/index.ts](packages/model-runtime/src/core/openaiCompatible/index.ts)

### 2.6 构建流水线

- [.github/workflows/build-custom-image.yml](.github/workflows/build-custom-image.yml)：仅在 `github.repository_owner == 'Mingtha'` 且推送 `custom/main`（或手动 dispatch）时触发，基于 GHA 缓存构建 `linux/amd64` 镜像推送至 GHCR。

---

## 3. 定期同步上游（`origin/main`）操作指南

### 3.1 检查与合并流程

1. 只读查看上游最新稳定版与本地状态：
   ```bash
   git fetch origin main --tags
   git log --oneline HEAD..origin/main
   ```
2. 在 `custom/main` 上合并目标稳定版（保留历史，不强制重写已推送的远端历史）：
   ```bash
   git merge --no-ff origin/main
   ```
3. 如依赖变更，使用 `pnpm install`（仓库禁用根 lockfile，不使用 `--frozen-lockfile`；如遇 npm 解析偶发报错先重试，不擅改版本或安全配置）。

### 3.2 高冲突热点与合并后底线复核

合并上游时以下文件最容易冲突，解决后须逐一复核 4 条底线：

- **高冲突热点**：
  - `packages/database/src/models/aiModel.ts`
  - `packages/database/src/repositories/aiInfra/index.ts`
  - `packages/model-runtime/src/providers/magpie/index.ts` 与 `packages/model-runtime/src/utils/modelParse.ts`
  - `apps/server/src/routers/lambda/{aiModel,aiProvider}.ts`
  - `src/features/Settings/provider/features/ProviderConfig/index.tsx` 与 `apps/server/src/modules/AgentRuntime/llmRelay/resolveLlmExecutionSite.ts`
- **合并后 4 条底线检查**：
  1. 权限与共享归属未被绕过：`providerConfigOwnerWhere`、`resolveProviderConfigAccess`、`requireProviderConfigAdmin` 在 tRPC / OpenAPI / WebAPI 新增入口上是否完整覆盖。
  2. 全服务端执行未被回退：`isProviderFetchOnClient` 与 `resolveLlmExecutionSite` 仍锁死服务端。
  3. 默认内置模型列表仍为 `-all`：`genServerAiProviderConfig.ts`。
  4. 及时清理已被上游正式收录的前置模型卡或别名（例如 `gemini4Hydrogen.ts`、`gemini-embedding-*`、`MAGPIE_CATALOG_ALIASES` 中的过时项），避免与上游重复定义。

---

## 4. 本地验证、发布与回退边界

### 4.1 本地质量验证

- **代码检查**：使用 `TZ=UTC bun run check --lint --test --type <改动文件...>`（不运行全仓 `bun run test`）。注意 Lint 可能自动修改文件，提交前需查看 `git diff`。
- **独立审查**：涉及认证、权限、会话隔离、数据写入 / 删除、并发 / 重试 / 协议或部署配置改动时，交付前须执行一次独立代码审查并逐项核实。
- **Magpie 网关只读探测**（不消耗额度，但不能代替真实页面验收）：
  ```bash
  curl -fsS --max-time 10 'http://127.0.0.1:3425/v1/models?kind=all'
  ```

### 4.2 生产发布与回退（须获当次明确授权）

不要把本地 `HEAD`、远端 `custom/main`、GHCR 镜像与线上运行容器视为同一版本。上线前先只读核对四方状态：

```bash
git status --short --branch
git log --first-parent -5 --oneline
gh run list --repo Mingtha/MingLobe --workflow build-custom-image.yml --branch custom/main --limit 3
docker image inspect "$(docker inspect lobehub --format '{{.Image}}')" \
  --format '{{index .Config.Labels "org.opencontainers.image.revision"}}'
```

获得上线授权后按以下步骤执行：

1. 核对目标 GitHub Actions 运行的 `headSha`、短 SHA 标签与镜像 revision。
2. **拉取已校验的不可变镜像摘要 / 短 SHA**，将其打标为 `~/lobehub-deploy` 中 `lobe` 使用的本地标签（避免盲目拉取可变的 `latest`；无需在本地额外保留旧镜像备份标签，如需回退应用镜像直接从 GHCR 拉取历史短 SHA）。
3. **仅更新 `lobe` 单服务**（不重启 PostgreSQL、Redis、RustFS、SearXNG、Gateway）：
   ```bash
   docker compose --project-directory "$HOME/lobehub-deploy" up -d --no-deps --pull never lobe
   ```
4. **上线后核验**：确认容器实际 `org.opencontainers.image.revision`、重启次数为 0、数据库迁移成功日志与首页 / 登录页可达，再按授权验收核心功能（注意生图收费接口避免重复触发）。
5. **数据库迁移不可逆风险**：跨上游版本升级常伴随 Drizzle 不可逆表结构 / 字段删除迁移（如 `v2.3.4` → `v2.3.6` 含 `0220`–`0228`），回退旧镜像**只能回退应用代码，不能逆转数据库迁移**；跨迁移升级前必须先确认迁移内容与备份 / 回退预案。
6. **出站 SSRF 配置**：若宿主机使用 fake-IP 代理（如 `198.18.0.0/16`），仅按实际需要配置 `SSRF_ALLOW_IP_ADDRESS_LIST`，不要借机放行内网段；上游调整图片 / 参考图 SSRF 校验后需单独验证参考图加载。

---

## 5. 已知边界与待排期技术债（2026-11-27 审查梳理）

以下为当前 `custom/main`（基于 `v2.3.6`）经全量代码审查与首轮优化后保留的已知边界与可排期优化项（首轮审查确认的 4 项 P1 问题、`assignment.modelPolicy.test.ts` 回归，以及移动端入口、前端加载 / 失败态、`deleteMember` 原子清理、无邮箱白名单拒绝、`signal`/ 分页上限均已修复）：

### 可排期优化

- [ ] **P2・事务内持有长外部 HTTP**：`AiModelModel.syncRemoteModels`（[packages/database/src/models/aiModel.ts](packages/database/src/models/aiModel.ts#L366-L389)）在 PG 事务与 advisory lock 内执行最长 30s 外部拉取；单站点默认 PG 可接受，若迁移至开启短 `idle_in_transaction_session_timeout` 的托管 PG 需将互斥锁与快照写库拆分。
- [ ] **P2・更改 `ADMIN_EMAIL` 不自动迁移既有配置**：[scripts/migrateServerDB/docker.cjs](scripts/migrateServerDB/docker.cjs#L31-L37) 仅同步 `users.role`，不迁移旧管理员名下的 `ai_providers`、`ai_models` 和 `signupAllowlist`。
- [ ] **P2・OpenAI 兼容 embeddings 传参收束**：[packages/model-runtime/src/core/openaiCompatible/index.ts](packages/model-runtime/src/core/openaiCompatible/index.ts#L505-L507) 全局移除 `user` 字段，后续可下沉为 provider 级兼容处理。
- [ ] **已知渠道边界**：部分网关推理档位（如 `ultra`）可入库保留但当前前端控件未暴露（按需保留）；未显式实现 `markComplete()` 完整性确认的第三方小众渠道（如 Replicate / Cloudflare 分页）在同步时仅增改不触发远端清理。
