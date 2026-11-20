---
title: Matrix / Synapse 接入
type: guide
status: current
audience: [operator, contributor]
owner: cyrene
verified: 2026-11-20
applies_to: packages/im-adapter / P0-C
---

# Matrix / Synapse 接入

`MatrixImAdapter` 用 Matrix Client-Server API 把能力目录发到房间。P0 环境没有 Docker，Synapse 未实际部署，因此**不提供未经运行验证的 `homeserver.yaml`**；`deploy/matrix/` 只保留指向本文的三行指针。

## 目标

让 `MatrixImAdapter` 能：

1. 以 bot 身份加入房间（`POST /_matrix/client/v3/join/{roomId}`）；
2. 发送能力目录消息（`PUT /_matrix/client/v3/rooms/{roomId}/send/m.room.message/{txnId}`）；
3. 读取最近消息与成员（`GET /rooms/{roomId}/messages`、`GET /rooms/{roomId}/joined_members`）。

## 本地起一套 Synapse（需要 Docker）

```bash
docker run -it --rm \
  -v "$PWD/deploy/matrix/data:/data" \
  -e SYNAPSE_SERVER_NAME=localhost \
  -e SYNAPSE_REPORT_STATS=no \
  matrixdotorg/synapse:latest generate

docker run -d --name synapse \
  -v "$PWD/deploy/matrix/data:/data" \
  -p 8008:8008 \
  matrixdotorg/synapse:latest
```

随后：

1. 注册 bot 用户并取得 access token；
2. 创建房间，把 bot 拉进房间；
3. 在节点环境里配置：

```bash
DSH_IM_DRIVER=matrix
DSH_MATRIX_HOMESERVER=http://127.0.0.1:8008
DSH_MATRIX_ACCESS_TOKEN=<bot token>
```

4. 调用 `POST /v1/im/channels/{roomId}/publish`，body 为 `{ "peerNodeId": "dsh:..." }`。

## 验证边界

- 未做 E2EE；加密房间会失败。
- 只以 bot 身份加入房间；其他成员由用户自己的客户端加入。
- `deploy/matrix/data` 已被 `.gitignore` 排除。
- 真实 Synapse 的验证属于 P1 待补项（见 [`evidence/gaps.md`](../evidence/gaps.md)；当前限制见 [`reference/compatibility.md`](../reference/compatibility.md) §4.3）。
