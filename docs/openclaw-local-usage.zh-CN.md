# OpenClaw 本地使用说明

本文档面向当前这台 Windows 机器上的使用者，记录最常用的启动、停止、监控和排障方法。

## 当前环境

- 仓库路径：`D:\projects\openclaw\openclaw`
- 配置路径：`C:\Users\Mr.P\.openclaw\openclaw.json`
- Gateway 地址：`http://127.0.0.1:18789/`
- 健康检查：`http://127.0.0.1:18789/healthz`
- 当前认证模式：`gateway.auth.mode = none`
- 当前绑定方式：`gateway.bind = loopback`

这意味着：

- 只能本机访问
- 当前前端页面不需要再手动输入 token

## 1. 手工启动 OpenClaw

### 方式 A：前台启动

适合日常手工启动、看日志、排障。

```powershell
cd D:\projects\openclaw\openclaw
node dist/index.js gateway run --force --verbose
```

特点：

- 当前终端会持续显示日志
- 想停止时直接按 `Ctrl + C`

### 方式 B：后台启动

适合不想占用当前终端时使用。

```powershell
Start-Process -FilePath node -ArgumentList 'dist/index.js gateway run --force --verbose' -WorkingDirectory 'D:\projects\openclaw\openclaw' -WindowStyle Hidden
```

## 2. 打开前端

直接访问：

- `http://127.0.0.1:18789/`

如果只是想让 OpenClaw 给出当前 dashboard 地址，也可以运行：

```powershell
cd D:\projects\openclaw\openclaw
node dist/index.js dashboard --no-open
```

## 3. 查看服务是否正常

### 方法 A：查看健康检查

浏览器打开：

- `http://127.0.0.1:18789/healthz`

正常情况下应返回：

```json
{"ok":true,"status":"live"}
```

### 方法 B：用命令查看状态

```powershell
cd D:\projects\openclaw\openclaw
node dist/index.js gateway status
```

### 方法 C：查看端口是否在监听

```powershell
netstat -ano -p tcp | findstr 18789
```

如果看到 `127.0.0.1:18789 LISTENING`，说明 Gateway 已经起来了。

## 4. 如何停止 OpenClaw

### 如果是前台启动

直接在启动它的终端里按：

```text
Ctrl + C
```

或者在终端输入

```
openclaw gateway stop
```

### 如果是后台启动

先找进程：

```powershell
Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'node' -and $_.CommandLine -match 'dist/index.js gateway run' } | Select-Object ProcessId,CommandLine
```

再停止：

```powershell
Stop-Process -Id <PID> -Force
```

如果只剩一个 gateway 进程，也可以直接把上一步查到的那个 `PID` 停掉。

## 5. 如何重启 OpenClaw

最稳妥的方法：

1. 先停掉旧进程
2. 再重新执行启动命令

后台重启常用组合：

```powershell
Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'node' -and $_.CommandLine -match 'dist/index.js gateway run' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Process -FilePath node -ArgumentList 'dist/index.js gateway run --force --verbose' -WorkingDirectory 'D:\projects\openclaw\openclaw' -WindowStyle Hidden
```

## 6. 如何看日志

### 方式 A：前台日志

如果你是用前台启动，日志会直接打印在终端里。

### 方式 B：查看运行状态日志

```powershell
cd D:\projects\openclaw\openclaw
node dist/index.js gateway status
```

输出里通常会显示类似：

- `File logs: ~\AppData\Local\Temp\openclaw\openclaw-xxxx.log`

### 方式 C：查看本地状态目录

OpenClaw 当前本地状态目录在：

- `C:\Users\Mr.P\.openclaw`

常见子目录：

- `logs`
- `identity`
- `workspace`
- `agents`

## 7. 开发模式启动

如果你是在改 OpenClaw 源码，希望热更新运行，可以用：

```powershell
cd D:\projects\openclaw\openclaw
corepack pnpm gateway:watch
```

说明：

- 这更适合开发，不适合日常稳定使用
- 如果改了前端 UI，通常还需要重新构建：

```powershell
cd D:\projects\openclaw\openclaw
corepack pnpm ui:build
```

## 8. 当前这套配置里你需要知道的事

- 当前已经改成 `auth.mode = none`
- 当前只监听 `127.0.0.1`
- 所以前端直接打开即可，不需要 token
- 如果以后你想改回 token 认证，需要修改 `C:\Users\Mr.P\.openclaw\openclaw.json` 里的 `gateway.auth.mode`

## 9. 如何获取微信二维码

当前这台机器已经切换到腾讯官方微信插件方案：

- 插件包：`@tencent-weixin/openclaw-weixin`
- 登录命令：`node .\openclaw.mjs channels login --channel openclaw-weixin`

### 重新拉起微信二维码

在仓库目录执行：

```powershell
cd D:\projects\openclaw\openclaw
node .\openclaw.mjs channels login --channel openclaw-weixin
```

正常情况下，终端会直接输出：

1. 一张字符二维码
2. 一个备用微信登录链接，格式通常类似：

```text
https://liteapp.weixin.qq.com/q/...
```

### 如果二维码过期

这条命令通常会自动刷新二维码。

如果你想手工重登，也可以先退出再重新登录：

```powershell
cd D:\projects\openclaw\openclaw
node .\openclaw.mjs channels logout --channel openclaw-weixin
node .\openclaw.mjs channels login --channel openclaw-weixin
```

### 如何确认微信已经连上

执行：

```powershell
cd D:\projects\openclaw\openclaw
node .\openclaw.mjs channels status --deep
```

如果看到类似下面结果，说明微信通道已经连通：

```text
openclaw-weixin ...: enabled, configured, running
```

### 补充说明

- 这套官方微信方案不需要 `WeChatPadPro`
- 也不需要 `127.0.0.1:8849`
- 如果字符二维码不方便扫码，优先使用命令输出的 `https://liteapp.weixin.qq.com/q/...` 链接

## 10. 常见问题

### 打不开前端

先检查：

1. `http://127.0.0.1:18789/healthz` 是否正常
2. `node dist/index.js gateway status` 是否显示正常
3. `netstat -ano -p tcp | findstr 18789` 是否有监听

### 提示端口占用

启动时用了 `--force`，通常会自动处理。

如果仍有问题，先查进程：

```powershell
netstat -ano -p tcp | findstr 18789
```

再按 PID 结束冲突进程。

### 前端又提示需要认证

检查配置文件：

- `C:\Users\Mr.P\.openclaw\openclaw.json`

确认这一段仍然是：

```json
"auth": {
  "mode": "none"
}
```

改完后重启 Gateway。
