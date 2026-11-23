---
title: ADR-0004：集成测试使用 PGlite 而非 testcontainers
type: adr
status: current
audience: [contributor, agent]
owner: cyrene
verified: 2026-11-16
applies_to: tests/integration、tests/e2e
---

# ADR-0004：集成测试使用 PGlite 而非 testcontainers

> 状态：已接受（P0 环境约束）· 日期：2026-11-16
> 关联：[`plans/archive/p0.md`](../plans/archive/p0.md) §2、§5.1、R8

## 背景

计划要求集成测试"不 mock 数据库"，用 `@testcontainers/postgresql` 起 `postgres:18`，验证迁移、唯一约束、nonce 去重、事务与并发。

实际执行环境：

- 本机没有 Docker，也没有可用的远程 Docker daemon；
- 安装 Docker Desktop 需要管理员权限与重启，超出本次任务范围；
- 但集成测试不能因此退化为 mock，否则约束与迁移行为不可信。

## 决策

使用 **PGlite**（`@electric-sql/pglite`）作为集成与 e2e 的数据库：

- PGlite 是编译为 WASM 的真实 PostgreSQL 引擎，不是模拟器；
- 同一套 SQL 迁移、同一套 Drizzle schema、同一套约束（主键、唯一、CHECK、外键）；
- 生产路径仍走 `pg` + PostgreSQL 18（`DSH_DB_DRIVER=pg`），由 `DbHandle` 抽象切换；
- `deploy/docker-compose.yml` 保留真实 PostgreSQL 的部署路径。

## 后果

正面：

- 迁移、唯一约束、事务回滚、CHECK 违规都能真实触发（测试断言 PostgreSQL 错误码 `23505` / `23514` / `23503`）；
- 测试无需 Docker，CI 与本地行为一致；
- 每个测试文件拿到独立数据库，互不污染。

负面：

- **单连接**：PGlite 一次只有一个连接，"并发"测试实际是把多个 Promise 串行化后竞争同一约束。它能证明"唯一约束只有一个赢家"，但不能证明多连接下的锁行为、隔离级别与死锁处理。
- 需要多连接并发验证时，必须在装有 Docker 的机器上跑 testcontainers 版本；这被登记为 P1 待补项。
- 数据库引擎版本跟随 PGlite 内置版本，不保证与 `postgres:18` 完全一致。

## 何时重新评估

- CI 提供 Docker 服务后，增加 `test:integration:docker` 变体，两种驱动跑同一组用例；
- 出现只能在多连接下复现的缺陷（死锁、序列化失败、连接池耗尽）。
