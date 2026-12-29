# 火山 Seed Audio 1.5 实战教程与 SoundRipple 音色克隆方案

> 2026-12-29 核对 · 火山方舟北京 · `doubao-seed-audio-1-5-261128` · [项目背景](./background.md) · [官方教程](https://docs.volcengine.com/docs/ark/seed-audio-1-5?lang=zh)
>
> 本文把火山的公开接口、旧项目试制经验、SoundRipple 的设计建议分开写。代码用于手动联调。此次整理未上传人声、未调用付费生成，跨集听感和旧复刻 ID 兼容性仍需实测。

**推荐路径**　选一段本人或已获授权的清晰单人录音，向方舟注册一次，等文件变为 `active`，用一句录音里没有的话试听。满意后绑定给角色。每次制作时按本段出场顺序重新编号，始终引用同一个声音。整个流程可以只接方舟，不必先接另一套声音训练服务。

- 第一次联调可按顺序看[选接入方式](#1-手上有什么就走哪条路)、[开通与估价](#2-开通成本与限制)、[官方音色试听](#3-先跑通一次官方音色试听)、[克隆自己的声音](#4-克隆音色从一段干声到可用的-file-id)。
- 做「我的音色」时，重点看[云端音色管理](#7-恢复列表过期与删除)和[交互及数据设计](#8-建议落到-soundripple-的交互和数据)。
- 制作页接入从[多人对戏](#5-多人对戏混合官方音色与注册音色)到[处理回执](#6-收到回执后做什么)、[整集制作](#9-从单段扩展到一整集)、[失败恢复](#10-进度失败恢复和排查)和[验收](#11-首轮验收清单)。
- 本文中的“克隆”指模型参考说话人的声音特征演绎新台词。“注册”指将参考声音作为可复用的音色文件保存到方舟。注册回执不能证明声音已经像本人。

## 1. 手上有什么，就走哪条路

| 已有材料                         | 给生成接口的值                                        | 适用场景                                                                                                              |
| -------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 火山官方精品音色 ID              | `speaker://zh_female_vv_uranus_bigtts`                | 快速选角，无须上传干声。从[官方 2.0 目录](https://docs.volcengine.com/docs/doubao-voice/tone-list-3?lang=zh)取真实 ID |
| 一段本地录音，先试一次           | `data:audio/wav;base64,...` 或服务可读取的 HTTPS 地址 | 直接作为参考。每次提交都会把素材交给云端处理，适合偶发试验                                                            |
| 想在整本书里复用的录音           | `file://file-v-…`                                     | 先用 Files API 注册。长期角色优先走这条路                                                                             |
| 在豆包声音复刻服务训练好的 `S_…` | **未确认可直接引用**                                  | 暂不作为可选的方舟音色。拿得到获授权的原始录音，就在方舟重新注册                                                      |

[音频生成 API](https://docs.volcengine.com/docs/ark/generate-audio-api?lang=zh) 将固定引用分成预置音色与自有音色两类。[豆包声音复刻](https://docs.volcengine.com/docs/doubao-voice/tone-training-http?lang=zh) 有自己的训练接口和标识。未找到方舟明确支持将该服务的复刻 ID 拼进 `speaker://` 的说明。仅持有一个 `S_…` 时，应先向火山确认互通范围，不能改个前缀就宣称导入成功。

**三个常见误解**

1. `file://` 后面是云端文件 ID。把 `D:\audio\voice.wav` 拼到这个前缀后面，模型读不到。
2. 参考声音负责“谁在说”。要说的台词应完整写在文本里。不要期待模型照搬参考音里的语句、背景乐或门响。
3. 角色名、头像、音色标签、云端 ID 各有用途。把列表性别改成「男声」不会改变实际发声。发生串声时先查角色绑定和请求中引用的顺序。

## 2. 开通、成本与限制

### 2.1 首次准备

1. 在[火山方舟控制台](https://console.volcengine.com/ark/region%3Acn-beijing/docs/seed-audio-1-5)切到北京，确认项目已开通 Seed Audio 1.5，检查余额、调用权限和可用额度。
2. 按[获取 API Key](https://docs.volcengine.com/docs/ark/api-key?lang=zh)创建该项目可用的密钥。同一轮联调使用同一项目、同一凭据范围。切换账号后先重新查音色。
3. 做一次最小验证，只需要方舟 API Key、一个官方音色 ID 和一小段文字。注册自有音色时再准备干声。无需先接入官方音色目录的动态同步服务。
4. 此文使用 `https://ark.cn-beijing.volces.com/api/v3`。调用方舟时使用 Bearer 鉴权。下载签名链接时不带方舟密钥。

### 2.2 一次试听究竟多少钱

按本次核对的[方舟模型价格表](https://docs.volcengine.com/docs/ark/model-pricing?lang=zh)，纯文字生音频和我们使用的**不含视频的参考生成**均按原始输出音频每分钟 **1.00 元**计价。按实际时长折算，不向上凑整分钟。下列示例未计优惠、其他模型或额外任务，实际账单以用户账户为准。

| 操作                                 | 估算                                                                                                              |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| 播放本地样音、回听已下载文件         | 无新生成请求                                                                                                      |
| 注册、查询或删除音色文件             | 按[Files API 费用说明](https://docs.volcengine.com/docs/ark/file-api?lang=zh)，文件管理本身免费，受容量与数量限制 |
| 生成 12 秒全新试音                   | 约 0.20 元                                                                                                        |
| 一次生成 90 秒双人对白               | 约 1.50 元，按本次输出总时长计算                                                                                  |
| 一集累计新生成 14 分钟，再重录 45 秒 | 约 14.75 元。旧录音即使弃用也要计入历史用量                                                                       |

完成后按 `sum(usage.duration_ms) / 60000 × 单价` 复算。不要使用后处理时长 `final_duration_ms`、导出 MP3 的长度、原稿字数或账户余额差额代替账单。缺失的用量标为「待核对」。分轨另按输出轨时长计价，含视频参考也另有价格，不能套用上表。

确认框建议写「预计新录约 45 秒，约 0.75 元。其余 8 段沿用已有录音。实际按生成时长结算。」没有可信的时长估算时只显示新录范围和单价。**先让用户确认，再提交云端生成。**

### 2.3 送出前的硬限制

以下针对多人有声剧的参考生成，见[模型限制](https://docs.volcengine.com/docs/ark/seed-audio-1-5?lang=zh)、[请求参数](https://docs.volcengine.com/docs/ark/generate-audio-api?lang=zh)和[文件限制](https://docs.volcengine.com/docs/ark/file-api?lang=zh)。

| 检查项   | 接口口径                                                                      | 客户端处理                                                         |
| -------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 文本     | 每次一条，最多 10,000 个字符，超出会截断                                      | 统计角色映射、规则、换行和台词组成的完整文本，超限先拆             |
| 参考声音 | 每次最多 6 个，预置、注册、直接音频合计                                       | 按最终引用数组计数。同声多句只传一次。全剧角色数不受这条单请求限制 |
| 干声     | WAV 或 MP3，单条 2–30 秒且不超过 15 MB，参考音频总时长不超过 180 秒           | 验证实际解码结果，不能只看扩展名。未知的预置音色时长不臆造         |
| 请求体   | 总上限 128 MB                                                                 | Base64 会膨胀，按最终编码字节数验证。长篇优先用固定 ID             |
| 输出     | 单次参考生成最多 360 秒                                                       | 在自然停顿处留出余量，不把 6 分钟当成推荐段长                      |
| 请求速率 | 教程列出同一主账号同一模型按版本合并，最多 120 RPM、并发 5                    | 首次建议串行。限流以账号实际配额为准，不在多窗口各开一套队列       |
| 音色库   | 每账号最多 1,000 个注册文件，处理与失败的也占名额。方舟托管文件共享账号 20 GB | 失败也要能查找与清理。音色注册只用方舟托管空间，不传 `tos`         |

## 3. 先跑通一次官方音色试听

以下示例用 **PowerShell 7**。在同一个终端按需执行。函数定义和拼装参数不会生成音频。调用 `Invoke-RippleTake` 会询问是否付费，确认后才发出一次同步请求。若只想试自己的声音，可定义函数后跳过 3.2，直接进入第 4 节。

### 3.1 初始化及公共函数

```powershell
$ErrorActionPreference = 'Stop'
$arkBase = 'https://ark.cn-beijing.volces.com/api/v3'
$model = 'doubao-seed-audio-1-5-261128'
$secret = Read-Host '输入方舟 API Key（隐藏）' -AsSecureString
$arkAuth = @{ Authentication = 'Bearer'; Token = $secret; MaximumRedirection = 0 }
$outDir = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'SoundRipple-Checks'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

function New-RippleReference([string]$Uri) {
    @{ type = 'audio_url'; role = 'reference_audio'; audio_url = @{ url = $Uri } }
}

function Invoke-RippleTake([string]$Text, [string[]]$References) {
    if ([string]::IsNullOrWhiteSpace($Text) -or $Text.Length -gt 10000) { throw '请检查文本长度' }
    if ($References.Count -lt 1 -or $References.Count -gt 6) { throw '需提供 1 至 6 个参考声音' }
    $items = @(@{ type = 'text'; text = $Text })
    foreach ($ref in $References) {
        $items += New-RippleReference $ref
    }
    $body = @{
        model = $model
        content = $items
        output_format = 'wav'
        audio_config = @{ sample_rate = 48000 }
        include = @('subtitles.srt', 'subtitles.jsonl')
    } | ConvertTo-Json -Depth 8 -Compress
    $bytes = [Text.Encoding]::UTF8.GetBytes($body)
    if ($bytes.Length -gt 128000000) { throw '请求体过大，请改用注册音色或拆段' }
    if ((Read-Host '本次将生成新音频，按时长收费。输入 YES 继续') -cne 'YES') { return }
    $reply = Invoke-RestMethod @arkAuth -Method Post -Uri "$arkBase/contents/generations" `
        -ContentType 'application/json; charset=utf-8' -Body $bytes -TimeoutSec 900
    if ($reply.error -or !$reply.content.audios -or !$reply.content.audios[0].url) {
        throw "请核对回执。请求 $($reply.id) 错误 $($reply.error.code)，请勿自动重发"
    }
    $reply
}

function Save-RippleAudio($Receipt) {
    $url = [uri]$Receipt.content.audios[0].url
    if ($url.Scheme -ne 'https') { throw '下载地址无效' }
    $name = [guid]::NewGuid().ToString('N')
    $target = Join-Path $outDir "$name.wav"
    Invoke-WebRequest -Uri $url -MaximumRedirection 0 -OutFile "$target.part" -TimeoutSec 180
    $header = [Text.Encoding]::ASCII.GetString(
        [byte[]](Get-Content -LiteralPath "$target.part" -AsByteStream -TotalCount 12))
    if ($header -notmatch '^RIFF[\s\S]{4}WAVE$') { throw '下载内容不是预期的 WAV 文件，请保留回执' }
    Move-Item -LiteralPath "$target.part" -Destination $target
    Get-Item -LiteralPath $target | Select-Object FullName, Length
}
```

这里将超时设置为联调值，不能拿它推算模型生成进度。手动示例只做基础检查，下载只验证 WAV 头。正式客户端还需做音频解码、权限、地址和完整性检查，见第 8 至 10 节。

### 3.2 第一次付费请求，可跳过

```powershell
$preset = 'speaker://zh_female_vv_uranus_bigtts'
$take = $null
$take = Invoke-RippleTake -References @($preset) -Text @'
普通话有声剧。旁白使用@音频1。只演绎冒号后的台词，不念角色名，无音乐。
旁白：末班船离开码头时，岸上的灯一盏接一盏地灭了。
'@
if ($take) {
    $take | Select-Object id, usage
    Save-RippleAudio $take
}
```

先听下载到文档目录 `SoundRipple-Checks` 的 WAV，确认台词完整、没有念出标签。若生成成功但下载失败，保持终端开启，单独运行 `Save-RippleAudio $take`。重新执行整段会新建一次生成。签名地址只在变量中保留，关闭终端后手动示例不提供断点恢复。

## 4. 克隆音色，从一段干声到可用的 file ID

### 4.1 录什么，怎么判断样本合格

**项目建议**。先录 10–20 秒自然说话的单人干声。安静房间、固定麦距、音量稳定，包含完整句、停顿和轻微语调变化。避开混响、削波、背景音乐、第二个人插话，以及为了展示情绪而刻意尖叫的录音。10–20 秒是方便听评的起点，平台接受的范围见第 2 节。

可自行录制这段示例，后面的试听会换另一段文字。

> 下午三点，修表铺刚开门。有人把一只旧怀表放在柜台上，问我还能不能修。我翻到背面，发现上面刻着今天的日期。

录完先在本地回放，听首尾有没有被切断。能使用 FFprobe 时，可选用以下命令检查实际编码、声道、时长和字节数。

```powershell
$sample = Get-Item -LiteralPath (Read-Host '输入本地 WAV 或 MP3 完整路径，不含引号')
if ($sample.Extension -notin @('.wav', '.mp3') -or $sample.Length -gt 15000000) {
    throw '请选择不超过 15 MB 的 WAV 或 MP3'
}
if (Get-Command ffprobe -ErrorAction SilentlyContinue) {
    ffprobe -v error -show_entries stream=codec_name,sample_rate,channels:format=duration,size -of json $sample.FullName
}
```

上传前确认声音本人已授权相应用途，包括云端处理、保存时间和使用范围。录音包含其他人的声音时换一段。**本地回放**只播放已有文件，**生成试音**会用新台词发起一次云端合成。两个按钮要分开。

### 4.2 只试一次，可跳过注册

本地 WAV 可以直接随本次请求作为参考。它仍会发往云端，不适合把同一段录音跟随整本书重复传送。要做系列角色，可以直接进入 4.3。

```powershell
if ($sample.Extension -ne '.wav') { throw '本示例只演示 WAV，MP3 可走下一节注册' }
$inline = 'data:audio/wav;base64,' + [Convert]::ToBase64String([IO.File]::ReadAllBytes($sample.FullName))
$oneOff = $null
$oneOff = Invoke-RippleTake -References @($inline) -Text '店主使用@音频1。只读冒号后的话。店主：你把表留在这里，明天上午再过来吧。'
if ($oneOff) { Save-RippleAudio $oneOff }
Remove-Variable inline
```

### 4.3 注册可复用音色

向 [POST /files](https://docs.volcengine.com/docs/ark/upload-files-api?lang=zh) 提交 multipart 表单。PowerShell 的 `-Form` 自动设置边界。不要把文件路径字符串放进 JSON 代替文件内容。

| 字段          | 设置                                                                            | 容易出错的地方                                               |
| ------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `purpose`     | `voice`                                                                         | 普通 `user_data` 文件不能按注册音色处理                      |
| `model`       | 此文固定的 Seed Audio 1.5 模型 ID                                               | 音色注册必须传。生成时沿用同一模型                           |
| `file`        | 本地文件对象                                                                    | 文件名避免包含真实姓名、电话等敏感信息                       |
| `description` | 可选，最多 500 字符                                                             | 供管理与辨认，勿当作修改声线的指令                           |
| `expire_at`   | 不传默认 7 天。可传未来 1–30 天的 Unix 秒级时间戳。音色文件另支持 `-1` 长期保留 | 不是相对秒数，也不是毫秒。长期保留要单独取得同意，可主动删除 |

示例默认使用 7 天规则。如果确认需要长期保存，在提交前将 `$keepLongTerm` 改为 `$true`。**注册和合成分开**，注册成功不触发试音。

```powershell
$keepLongTerm = $false
$form = @{
    purpose = 'voice'
    model = $model
    file = $sample
    description = 'SoundRipple-' + [guid]::NewGuid().ToString('N')
}
if ($keepLongTerm) { $form.expire_at = '-1' }
$voice = $null
$voiceId = $null
Write-Host "本次注册标记 $($form.description)"
if ((Read-Host '确认获得授权并同意上传至方舟，输入 UPLOAD') -ceq 'UPLOAD') {
    $voice = Invoke-RestMethod @arkAuth -Method Post -Uri "$arkBase/files" -Form $form
    $voiceId = $voice.id
    $voice | Select-Object id, purpose, model, status, expire_at, description
}
```

拿到 `file-v-…` 后立即保存 ID 和注册标记。上传超时且没有收到 ID 时，先按第 7 节列出云端文件核对标记，避免相同录音重复占位。标记用于找回，不代表服务端保证幂等。

### 4.4 等待异步处理

[文件查询接口](https://docs.volcengine.com/docs/ark/search-files-api?lang=zh)返回 `processing` 时仍在准备，`active` 才能引用，`failed` 查看 `error.code` 与 `error.message`。只查询原文件，不重新上传。以下最多检查 20 次，达到上限仍可稍后继续查同一个 ID。

```powershell
function Get-RippleVoice([string]$FileId) {
    if ($FileId -notmatch '^file-v-[a-zA-Z0-9_-]+$') { throw '缺少有效的注册音色 ID' }
    Invoke-RestMethod @arkAuth -Method Get -Uri "$arkBase/files/$FileId"
}

function Assert-RippleVoice($File, [string]$ExpectedId) {
    if ($File.id -cne $ExpectedId -or $File.purpose -ne 'voice' -or $File.model -cne $model) {
        throw '音色、用途或模型不一致，请核对账号与文件'
    }
    if ($File.status -ne 'active') { throw "音色尚不可用 $($File.status) $($File.error.code)" }
    if ($File.expire_at -ne -1 -and $File.expire_at -le [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()) {
        throw '音色已过期或缺少有效期信息'
    }
}

for ($n = 1; $n -le 20; $n++) {
    $voice = Get-RippleVoice $voiceId
    if ($voice.status -ne 'processing') { break }
    Write-Host "音色处理中，已查询 $n 次"
    Start-Sleep -Seconds 3
}
Assert-RippleVoice $voice $voiceId
$voice | Select-Object id, status, expire_at
```

### 4.5 用新台词试听并决定是否保留

```powershell
Assert-RippleVoice (Get-RippleVoice $voiceId) $voiceId
$trial = $null
$trial = Invoke-RippleTake -References @("file://$voiceId") -Text @'
店主使用@音频1。普通话，只演绎冒号后的内容。不念角色名，不加配乐。
店主：你把表留在这里，明天上午再过来吧。
店主：等等，你刚刚说，这只表是谁送给你的？
'@
if ($trial) { Save-RippleAudio $trial }
```

先听音色是否接近样本，再听陈述句和问句的自然程度。不要用上传时那段台词来证明克隆成功。

- **声音像，演法不满意**。复用同一个 ID，只修改这一段的简短场景提示，确认后重新生成音频。不要重复注册。
- **声音本身不像**。先排查是否绑定错 ID。确认无误再用更干净的样本注册候选 B。同一句对照试听，满意后由用户选择是否替换 A。
- **满意**。保存本次样音和 ID，绑定角色。点击「保存并绑定」只写绑定关系，不再生成。需要长期保留时检查真实 `expire_at`。临时文件不会因为绑定而自动续期，长期版本应经确认另行注册并重新验证。

## 5. 多人对戏，混合官方音色与注册音色

### 5.1 先确定角色，再从同一张表生成文字和引用数组

示例使用官方女声当旁白，刚才的授权音色演店主。这里的 `@音频1` 指第一项音频引用。即使文本占据 `content[0]`，声音编号仍从 1 开始。

| 台词归属 | 本段标记 | 实际引用                               |
| -------- | -------- | -------------------------------------- |
| 旁白     | `@音频1` | `speaker://zh_female_vv_uranus_bigtts` |
| 店主     | `@音频2` | `file://` 加上刚才查询为 active 的 ID  |

```powershell
Assert-RippleVoice (Get-RippleVoice $voiceId) $voiceId
$cast = @('speaker://zh_female_vv_uranus_bigtts', "file://$voiceId")
$scene = @'
中文多人有声剧，普通话。旁白使用@音频1，店主使用@音频2。
按顺序演绎冒号后的全部原文，保留动作叙述，不读行首角色名和括号标签。心声由本人演绎。无配乐。
旁白：店主掀开怀表的背盖。里面的齿轮还在转。
店主：这块表，昨天就已经修好了。
旁白：他抬头看了一眼墙上的钟。
店主（心声）：怎么又是三点？
'@
$duet = $null
$duet = Invoke-RippleTake -References $cast -Text $scene
if ($duet) {
    $duet | Select-Object id, usage
    Save-RippleAudio $duet
}
```

### 5.2 核对最终请求形状

下面是等价的结构示例，文件 ID 为占位符。应用应从上面的角色表按顺序构造数组，避免手写两份映射。完整字段以[生成 API](https://docs.volcengine.com/docs/ark/generate-audio-api?lang=zh)为准。

```json
{
  "model": "doubao-seed-audio-1-5-261128",
  "content": [
    {
      "type": "text",
      "text": "中文多人有声剧，普通话。旁白使用@音频1，店主使用@音频2。\n按顺序演绎冒号后的全部原文，保留动作叙述，不读行首角色名和括号标签。心声由本人演绎。无配乐。\n旁白：店主掀开怀表的背盖。里面的齿轮还在转。\n店主：这块表，昨天就已经修好了。\n旁白：他抬头看了一眼墙上的钟。\n店主（心声）：怎么又是三点？"
    },
    {
      "type": "audio_url",
      "role": "reference_audio",
      "audio_url": { "url": "speaker://zh_female_vv_uranus_bigtts" }
    },
    {
      "type": "audio_url",
      "role": "reference_audio",
      "audio_url": { "url": "file://file-v-REPLACE_WITH_REAL_ID" }
    }
  ],
  "output_format": "wav",
  "audio_config": { "sample_rate": 48000 },
  "include": ["subtitles.srt", "subtitles.jsonl"]
}
```

### 5.3 编导应当给多少指导

旧版《半间古屋》的有效做法是保留明确的角色映射与原文约束，把常规语气留给上下文。它是个好起点，还要用更多样本验证。参照[官方提示词指南](https://docs.volcengine.com/docs/ark/seed-audio-1-5-prompt-guide?lang=zh)，用以下顺序做听评。

1. **基线**。只给角色、语种、忠实朗读规则、顺序台词。剧本正文原样保留，提示与原文分开存储。
2. **旁白平淡时**。只加一句具体情境，如「店主还没意识到自己已经经历过这一天。旁白贴近听者，最后一句留出那一瞬间的迟疑。」听同一段，检查节奏是否改善、有没有误读提示。
3. **局部重点**。确有必要再强调一次停顿、插话或音效。每次只改一个变量，保留上一版。不要把角色履历复制成每句的语气说明。
4. **需要分开混音时**。先试明确要求干净人声，不在同一段同时生成必须能独立撤掉的音乐。本地叠加可以单独修改。若模型已经混入效果，不能承诺本地静音就可移除。

## 6. 收到回执后做什么

`POST /contents/generations` 是同步接口。此处的 `id` 是请求标识，用于核账与排查。不要把它当作异步视频任务 ID。**音色注册需要查文件状态，配音生成等待本次 HTTP 响应**。详细定义见[生成响应](https://docs.volcengine.com/docs/ark/generate-audio-api?lang=zh)。

| 字段                      | 客户端动作                                                                                                       |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `id`、`error`             | 同时校验 HTTP 状态及响应体。出现错误或缺产物不能标为制作成功                                                     |
| `content.audios[].url`    | 正常参考生成应找到目标音频。本机先安全保存回执，再下载、解码校验、落盘                                           |
| `content.subtitles[]`     | 由 `include` 请求。按 `format` 找到 SRT 和 JSONL。参考生成下分别提供句级与字级时间，可用于对照漏读，仍需人工抽听 |
| `usage.duration_ms`       | 计费用量。记录每次尝试，包含最后没有被采用的片段                                                                 |
| `usage.final_duration_ms` | 后处理时长。拼接和字幕偏移最终以实际音频时间轴为准                                                               |

生成结果的音频、字幕下载链接有效期 **24 小时**，每个链接最多下载 **100 次**。这与注册声音的有效期是两件事。下载时不要将签名链接写入日志或公开文档。试听脚本不自动下载字幕，想保存刚才双人示例的字幕可执行下面一段。

```powershell
foreach ($s in $duet.content.subtitles) {
    if ($s.format -notin @('srt', 'jsonl') -or ([uri]$s.url).Scheme -ne 'https') { continue }
    $path = Join-Path $outDir ("{0}.{1}" -f [guid]::NewGuid().ToString('N'), $s.format)
    Invoke-WebRequest -Uri $s.url -MaximumRedirection 0 -OutFile $path
    Write-Host $path
}
```

音频格式支持 WAV、MP3、PCM、Ogg Opus。这里选 WAV 48 kHz 作为制作中间文件，便于统一编辑。语速、音量和音调先保持默认，按需再分别调整 `speech_rate`、`loudness_rate`、`pitch_rate`。语速和音量可设 −50 至 100，音调可设 −12 至 12。它们是请求级参数，不能靠整体调高音调修复某个角色的绑定错误。

## 7. 恢复列表、过期与删除

### 7.1 找回已注册音色

按[文件列表 API](https://docs.volcengine.com/docs/ark/list-files-api?lang=zh)限定 `purpose=voice`，读取 `data`。只要 `has_more` 为真，就把 `last_id` 作为下一页的 `after`。仅查看示例不改云端。

```powershell
$cursor = ''
$files = @()
do {
    $pageUrl = "$arkBase/files?purpose=voice&limit=100"
    if ($cursor) { $pageUrl += '&after=' + [uri]::EscapeDataString($cursor) }
    $page = Invoke-RestMethod @arkAuth -Method Get -Uri $pageUrl
    $files += @($page.data | Where-Object { $_.purpose -eq 'voice' })
    if ($page.has_more -and (!$page.last_id -or $page.last_id -eq $cursor)) { throw '分页游标异常' }
    $cursor = $page.last_id
} while ($page.has_more)
$files | Select-Object id, description, model, status, expire_at
```

临时实验文件可以按注册标记找回。只看见文件 ID 无法还原原来的本地角色、作品归属及其授权范围。恢复时应先核对账号、用途、模型、有效期与授权，再由用户选择要关联的声音。不要把同账号下其他工具上传的声音全部划成当前项目所有。

### 7.2 撤销和清理

**下方是可选的真实云端删除，普通试听不要执行。** 先确认是自己刚建的测试文件、没有角色继续使用。示例要求在列表中找到目标并再次输入 ID。根据[删除文件 API](https://docs.volcengine.com/docs/ark/delete-files-api?lang=zh)，以 `deleted=true` 确认云端删除，旧 ID 随即不可用。

```powershell
$removeId = Read-Host '仅输入待清理的测试音色 ID，回车跳过'
if ($removeId) {
    $picked = @($files | Where-Object { $_.id -ceq $removeId })
    if ($picked.Count -ne 1 -or $picked[0].description -notmatch '^SoundRipple-[0-9a-f]{32}$') {
        throw '未找到唯一的 SoundRipple 测试音色，请先刷新列表并核对'
    }
    $current = Get-RippleVoice $removeId
    if ($current.id -cne $removeId -or $current.purpose -ne 'voice' -or
        $current.description -cne $picked[0].description) { throw '文件信息不一致，已停止' }
    $current | Select-Object id, description, status, expire_at
    if ((Read-Host '云端删除不可撤销，再次输入完整 ID 确认') -ceq $removeId) {
        $removed = Invoke-RestMethod @arkAuth -Method Delete -Uri "$arkBase/files/$removeId"
        if (!$removed.deleted) { throw '云端删除未确认，请重新查询' }
        Write-Host '已删除该云端测试音色'
    }
}
```

联调结束可关闭终端释放内存中的凭据和签名地址。下载目录里的私有音频、字幕及失败遗留的 `.part` 由使用者自行管理，不要提交进仓库。

## 8. 建议落到 SoundRipple 的交互和数据

本节为拟议方案。交接时[音色类型](../apps/renderer/src/types/modules/voice.ts)允许 `system` 与 `clone` 两种来源，[音色库页面](../apps/renderer/src/views/voice-library/index.vue)已能操作本地列表。仅在前端持有 `File` 或过滤列表，不能说明云端注册或删除已经完成。

### 8.1 用户只需要知道这几个动作

| 用户动作     | 实际执行                                                               | 成功后                                 | 失败后                                             |
| ------------ | ---------------------------------------------------------------------- | -------------------------------------- | -------------------------------------------------- |
| 选官方音色   | 播放已有样音或从目录选择                                               | 保存官方 ID                            | 样音加载失败独立显示，避免触发收费生成             |
| 新建克隆     | 本地选择或录制、回放、检查、确认授权和保留期                           | 上传一次，立即记录返回 ID              | 保留表单。未知结果先查列表                         |
| 等待注册     | 只查文件状态                                                           | 就绪后允许试音                         | 失败展示原因和更换录音入口，已占用的失败文件可清理 |
| 试音         | 用户确认后，使用新台词生成一次                                         | 显示可播放候选、重新生成、换录音、保存 | 已有链接就重试下载。未确认结果时提示核账           |
| 保存并绑定   | 本地事务保存声音版本和角色关联                                         | 不重复上传、不再次生成                 | 可重试保存，不丢候选                               |
| 更换声音     | 选择已可用的新版本                                                     | 显示哪些段落受影响，由用户决定重录范围 | 原绑定与成品仍可回听                               |
| 删除我的克隆 | 先列出引用它的作品与角色，确认后删除应用管理的云端文件，再清理本地记录 | 显示已删除，原已导出的成品不随之清空   | 保留待清理记录和重试入口，禁止假报成功             |

- 系统预置音色只读。解除角色绑定不触发云端删除。同一声音供多部作品使用，需明确展示所有已知影响。外部导入的共享文件未经确认不做云端清理。
- 用户放弃候选时，若确实创建了无人引用的云端文件，提供「清理本次上传」并跟踪结果。不能在用户每次退出弹框时悄悄堆一个文件。
- 本地部分删除失败后，记录「云端已删，待清理本地」，只重试本地步骤。若权限不足或账号切换导致查询失败，先核对身份，不直接认定云端已删。
- 保留期、使用授权、模型可用性是三项独立检查。即使云端为永久保留，用户撤回授权或授权到期后也要阻止新合成。

### 8.2 建议保存的最少信息

| 对象     | 关键字段                                                                                                                      | 为什么要分开                                 |
| -------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 本地音色 | `voiceId`、展示名、来源、性别/年龄标签、样音引用                                                                              | 改显示名称不应改变实际声音                   |
| 音色版本 | `versionId`、`voiceId`、`speakerId` 或 `fileId`、模型、账号与项目范围、注册标记、处理状态、有效期、授权状态、是否由本应用管理 | 换录音产生新版本，不能覆盖历史身份           |
| 角色绑定 | `workId`、`roleId`、`versionId`                                                                                               | 同一声线可以服务多个角色。旁白按作品独立选声 |
| 段落快照 | 原文行 ID、台词、角色 ID、版本 ID、引用顺序、最终文本、输出参数                                                               | 可以还原“第 3 句为什么听成了另一个人”        |
| 生成尝试 | 本地尝试 ID、请求 ID、阶段、用量、受保护的临时回执、本地文件引用、错误分类                                                    | 一段可能多次生成。选中版本和累计花费分别统计 |

从角色找到声音时按稳定 ID 关联，不能按展示名、性别或列表下标关联。依照仓库[安全规则](../.rules/security.md)，密钥由主进程加密保存，受控调用进程在内存使用。渲染进程只拿必要状态。日志与排障文档屏蔽密钥、签名链接、Base64、完整个人路径和未经允许的原稿。下载仅走受控地址，逐个验证来源、协议、重定向、大小与媒体内容。

## 9. 从单段扩展到一整集

**开发验证与产品流程**。双人短稿可用于开发联调。用户确认台词归属后直接进入音频制作，不要求预先生成片段。[方舟音频生成 API](https://docs.volcengine.com/docs/ark/generate-audio-api)以 `usage.duration_ms` 记录原始输出音频时长，未列出独立的试制模式。短稿生成同样属于正式生成，回听已有本地文件无需重新调用。

以下为客户端实现建议。接入前须从对应版本官方文档核实接口、限制与计费，标明来源。未核实的能力留作待讨论项，不作为既定流程。

1. **原稿对照**。保留原始文字与行号。AI 识别旁白、对话、群消息、心声、引号外动作和角色别名。让用户确认低置信度项，不能把疑似说话人直接降级为旁白。按顺序拼回可读文字，与原稿做差异检查。
2. **绑定检查**。每个出场角色，包括旁白，都要解析到可用音色。注册音色必须属于当前凭据范围、模型匹配、已授权且就绪。失效时定位到角色，禁止静默切换成另一条系统声音。
3. **分段**。优先按场景、对话回合、自然停顿切。逐句试加，重新计算去重后的引用数、最终文本长度与预估时长。在超过上限前回退到最近的自然边界。可先试 45–90 秒一段，用真实听感、接缝和返工成本调整。超长单句也要保留原文位置，不允许截掉后半句。
4. **编译每段**。按首次出场顺序，对声音版本去重并编号。由同一份有序数组生成文字中的 `@音频N` 和 API 的引用列表。两角色用同一音色需明确提醒。编译后验证每个编号都能解析、顺序一致且没有多余的引用。
5. **生成与复用**。根据模型、完整文本、音色版本与顺序、输出配置及凭据范围计算复用标识。确认本地文件仍然存在且可解码。是否支持单段重新生成及默认复用策略待讨论。重新生成前须明确本次费用，失败保留原版。
6. **整集导出**。按剧本段序拼接，不按网络完成顺序排列。统一采样率与声道，检查段头段尾、停顿和音量。按实际拼接偏移合并字幕。改本地配乐、封面或导出格式时，不重新提交人声生成。

**编号变化示例**。第一段是「旁白、店主、旁白」，引用为 `[官方旁白, 店主文件]`，店主用 `@音频2`。第二段只有店主，引用变成 `[店主文件]`，店主用 `@音频1`。两次用同一 `fileId`。若第七个不同声音即将加入，先在前一轮对话结束处分段，再为后段重建映射。

## 10. 进度、失败恢复和排查

### 10.1 展示事实，不编造百分比

```text
剧本第 4 / 10 段 · 第 25–36 句 · 旁白、店主
已完成 2 段，复用 1 段
等待火山返回音频 · 已等待 38 秒
```

澄清「第几段」指第几个实际请求还是剧本编号，复用段单列。可展示校验、已提交、等待响应、下载、校验音频、拼接和导出。收到总字节数时才显示下载百分比。同步生成没有可依赖的句级进度，不能靠计时器宣称第几句已经录完。停止时先取消未发出的任务，已提交的请求不保证停止或免计费。

### 10.2 同一个错误提示背后，按钮应当不同

| 现象                       | 先查什么                                                                        | 下一步按钮                   |
| -------------------------- | ------------------------------------------------------------------------------- | ---------------------------- |
| 文件格式、时长、体积不符   | 本地解码信息，是否含多个人声或明显噪音                                          | 更换录音                     |
| 注册后一直处理中           | 用原 ID 查状态和项目，检查是否已有失败详情                                      | 刷新状态                     |
| 提示无效参数               | 先查错误代码和字段。区分 `purpose`、`model`、引用前缀、编号、角色用途和参数类型 | 修改后检查                   |
| 账号无权限或看不到原音色   | API Key 对应项目、模型开通、账号范围、文件是否过期                              | 检查配置或重新绑定           |
| 限流                       | 检查同账号其他窗口的在途请求与滚动请求数                                        | 暂停队列、稍后继续           |
| 发送后超时、断网、回执缺失 | 保留本地尝试和已知请求编号，结果与费用可能不明                                  | 核对用量、明确确认后重新生成 |
| 已收到音频 URL，下载中断   | 检查地址时效、网络、代理、磁盘和临时文件                                        | 重试下载，不再请求生成       |
| 音频有效，保存或混音失败   | 查目录权限、空间和已完成段文件                                                  | 重试保存或重新混音           |
| 能听但角色串声             | 对照角色原样音、角色版本、最终提示、引用数组、播放文件和缓存键                  | 定位角色、只返录受影响段     |

应用重启时，先恢复有可用回执的下载，再恢复本地校验和拼接。仅有“已提交”记录而缺少回执的，标为结果未知。签名链接到期也不能假定可以通过请求 ID 补领，未经用户确认不重发。

## 11. 首轮验收清单

按顺序验证，每一步记录使用的模型 ID、音色来源、通过与否、请求编号和用量。离线测试可用虚拟回执，真实听感必须以实际音频为准。

- [ ] **官方音色**。只用一个 `speaker://`，听完短句，确认句子完整、没有朗读人名标签。
- [ ] **克隆**。授权干声注册一次，观察 `processing → active` 或直接就绪。换一句未出现在样本中的文字，确认听到的是新台词。
- [ ] **双人对戏**。官方旁白和注册声音交替演绎，检查旁白切换、问句、心声以及末句是否完整。
- [ ] **跨段与跨集**。同一角色在下一段交换引用位置，新建一集继续用同一个 ID，重启后复测。听评音色、口音、年龄感及段落接缝。
- [ ] **超限与复用**。用七个不同声音和超长文本做本地预检，验证拆段、行号覆盖、无漏句。待复用方案确定后验证实际请求与用户确认的生成范围一致。
- [ ] **异常恢复**。模拟注册处理中、失败、过期、切换账号、下载中断、磁盘写入失败和无回执，统计每次外发请求，确认没有重复收费调用。
- [ ] **删除**。仅用独立测试文件。删除前列出关联，删除后云端列表和本地状态一致，旧绑定不再发包，已导出音频仍可回听。
- [ ] **最终样片**。回到[项目背景中的《半间古屋》试制资料](./background.md)，用原稿自动产出角色表和请求，比较过去固定输入的听感。再换一集未专门适配的原稿，核对返工次数和实际成本。

文档核对能说明平台开放了哪些接口。已有 `S_…` 音色能否跨产品直用、同一自有音色跨集能保持多高的相似度、哪种段长最合适，仍是三项单独的验证任务。
