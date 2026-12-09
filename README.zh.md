# DSH Commons

[English](README.md) · 简体中文

本文是英文 README 的译文，滞后以英文为准。

DSH Commons 让每个圈子都能在 DeepSeek Harness（DSH）里拥有专属频道，自主选择在哪里开站、邀请谁加入。各圈子可以自行托管，无需项目方运营的中心服务器、全局账号或公共目录。项目以**成员共同治理**为核心，目标是让成员在频道主设定的规则内发起提案，一起决定频道怎样改变。[站内身份与房间归属](docs/adr/0006-community-service-identity-and-rooms.md)

## 成员怎样共同治理频道

计划中的第一个样例从一次新模型发布开始。一名成员提议临时更换频道头像庆祝，有投票资格的成员都能看到候选图片和使用期限。截止时若赞成票过半，提案交给频道 Agent。Agent 对照频道主设定的围栏审核提案和图片，符合规则时调用受限工具换上成员表决的那张图。庆祝期结束，站点恢复原头像。成员可以查看表决结果和实际执行记录。[频道共同治理开发计划](docs/plans/channel-governance.md)

## 当前可用

- **运营自己的圈子。** 服务主可以开站、建社区和房间、分享邀请。成员可以用通行密钥登录，在群组里聊天和投票，在频道里看公告。房间权限由所属站点核验，运营操作会记录实际操作者。[社区后端验证](docs/evidence/p1-community-backend.md) · [社区服务契约](specs/002-community-service/spec.md)
- **自主选择协作节点。** 独立运营的节点可建立信任，直接发起经授权的签名调用。接收节点核验调用方以及该项能力的授权。房间成员身份、运营权限与跨节点调用授权各有各的范围。仓库提供协议、参考节点、DSH 插件、SDK 和适配器。[双节点验证](docs/evidence/p0-verification.md) · [架构说明](docs/explanation/architecture.md)

## 开始使用

- **加入圈子。** 安装 DSH 插件，打开 Commons，使用服务主提供的站点地址或邀请加入。[插件指南](docs/guides/dsh-plugin.md)
- **开办圈子。** 部署社区节点、PostgreSQL、Synapse 和媒体存储，开通首个服务包。[自托管部署指南](docs/guides/community-docker.md)
- **参与开发。** 在本机运行节点，试一次双节点签名调用。[上手指南](docs/getting-started.md) · [文档地图](docs/README.md)

## 路线图

项目处于 Pre-alpha 阶段。插件发现与分发交给 DSH 插件商店。Commons 的下一项里程碑是在自托管站点跑通投票换头像，并将成员表决到决议生效的过程录成项目介绍短片。[治理里程碑与验收条件](docs/plans/channel-governance.md) · [DSH Desktop 验证](docs/evidence/p1-dsh-desktop.md) · [缺口清单](docs/evidence/gaps.md)

许可证待定。
