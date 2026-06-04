# Authenticator 微信小程序

个人和朋友使用的 TOTP 二次验证码小程序。前端是微信小程序原生 TypeScript，后端是 Cloudflare Workers，数据存储在 Cloudflare D1。

## 功能

- 微信 `wx.login` 登录，同一微信账号换设备后自动同步自己的验证码数据。
- 扫码解析标准 `otpauth://totp/...` 二维码，也支持手动输入 Base32 密钥。V1 仅支持常见的 SHA1 TOTP。
- 首页展示服务名、账号、6 位动态验证码、圆形倒计时和复制操作。
- 详情页集中查看参数、编辑和删除，避免首页操作过于拥挤。
- D1 不保存明文 TOTP secret：Worker 使用 `VAULT_MASTER_KEY` 加密每用户 `vaultKey`，再用 `vaultKey` 加密每条验证码密钥。
- 所有业务接口只按当前 token 对应的用户查询数据，不接受客户端传 openid 或 userId 决定归属。

## 项目结构

```text
authenticator/
├── miniprogram/                 # 微信小程序前端
│   ├── pages/index/             # 验证码列表
│   ├── pages/add/               # 扫码/手动添加和编辑
│   ├── pages/detail/            # 参数详情、编辑入口和删除确认
│   ├── pages/settings/          # 登录态和数据安全说明
│   ├── services/                # 前端 API 和登录封装
│   └── utils/totp.ts            # Base32 + SHA1 TOTP 计算
├── assets/                      # 小程序头像和测试二维码素材
├── cloudflareWorkes/            # Cloudflare Worker 后端
│   ├── worker.js                # 路由入口
│   ├── handlers/                # 登录、鉴权、加密、TOTP 处理
│   ├── migrations/0001_init.sql # D1 建表脚本
│   └── wrangler.toml            # Worker/D1 配置
└── project.config.json          # 微信开发者工具配置
```

## 需要替换的配置

1. 小程序 AppID：确认 `project.config.json` 里的 `appid` 是否为正式小程序。
2. 前端 API 地址：替换 `miniprogram/config.ts` 中的 `API_BASE_URL`。
3. D1 数据库 ID：创建 D1 后替换 `cloudflareWorkes/wrangler.toml` 里的 `database_id`。
4. Cloudflare Secrets：
   - `WX_APPID`：微信小程序 AppID。
   - `WX_SECRET`：微信小程序 AppSecret。
   - `VAULT_MASTER_KEY`：用于加密每用户 vaultKey 的主密钥，建议至少 32 字符随机值。
   - `TOKEN_SECRET`：用于 HMAC hash 业务 token 的随机密钥，建议至少 32 字符随机值。

## 本地开发

```bash
npm install
npm run typecheck
```

微信开发者工具：

1. 导入本项目目录。
2. 确认小程序目录为 `miniprogram/`。
3. 开发阶段如果使用 Worker URL 或未配置合法域名，可在开发者工具本地设置中临时关闭“校验合法域名”。
4. 真机和正式版必须在微信公众平台配置 request 合法域名。

## Cloudflare 部署

首次部署：

```bash
npx wrangler login
npx wrangler d1 create authenticator
```

将命令返回的 `database_id` 写入 `cloudflareWorkes/wrangler.toml` 后，设置密钥：

```bash
npx wrangler secret put WX_APPID --config cloudflareWorkes/wrangler.toml
npx wrangler secret put WX_SECRET --config cloudflareWorkes/wrangler.toml
npx wrangler secret put VAULT_MASTER_KEY --config cloudflareWorkes/wrangler.toml
npx wrangler secret put TOKEN_SECRET --config cloudflareWorkes/wrangler.toml
```

初始化 D1 并部署：

```bash
npx wrangler d1 migrations apply authenticator --remote --config cloudflareWorkes/wrangler.toml
npm run worker:dry-run
npm run worker:deploy
```

部署完成后，把 Worker URL 或自定义域名写入 `miniprogram/config.ts`。正式发布建议绑定 HTTPS 自定义域名，并在微信公众平台添加到 request 合法域名。

## 微信发布

1. 微信公众平台准备小程序名称、头像、简介、服务类目。
2. 配置服务器域名：将 Worker HTTPS 域名加入 request 合法域名。
3. 微信开发者工具上传代码。
4. 在公众平台提交审核。
5. 审核通过后发布正式版。

个人小程序建议保持工具属性，不接入支付、手机号、商业交易和需要额外资质的能力。

## 验收清单

- 扫描标准 `otpauth://totp/...` 能正确填充服务名、账号、secret、位数和周期；非 SHA1 算法暂不保存。
- 手动添加、编辑、删除后首页即时刷新。
- SHA1 / 6 位 / 30 秒验证码与常见 Authenticator App 一致。
- D1 中 `totp_accounts.encrypted_secret` 不是明文 secret。
- 用户 A 无法通过接口读取、修改或删除用户 B 的数据。
- 缺少 `WX_APPID`、`WX_SECRET`、`VAULT_MASTER_KEY` 或 `TOKEN_SECRET` 时，后端返回明确配置错误。
