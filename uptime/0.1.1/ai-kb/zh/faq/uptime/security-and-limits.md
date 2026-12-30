---
id: uptime-faq.faq
title: 服务巡检常见问题与安全边界
type: faq
feature: uptime
scope: end-user
locale: zh
aliases:
  - 为什么无法探测 169.254.169.254
  - 为什么公开状态页不能上传 SVG Logo
  - 内网服务能监控吗
related_tools: []
related_pages: [application]
prerequisites:
  - 已安装 uptime 插件
last_verified: "0.1.0"
---

# 服务巡检常见问题与安全边界

## 可以监控企业内网服务吗？
可以。安装参数 `UPTIME_ALLOW_PRIVATE_NET` 默认为 `true`，允许探测内网 OA、数据库端口及微服务。如需限制仅探测公网，可在应用设置中将其改为 `false`。

## 为什么提示目标地址被 SSRF 安全策略拦截？
为防止云元数据凭据泄露，无论是否开启内网探测，系统始终强制拦截 `169.254.0.0/16`、`metadata.google.internal`、`100.100.100.200` 等云元数据与链路本地地址（包括域名解析到这些网段的情况）。

## 为什么品牌 Logo 不能上传 SVG？
公开状态页面向外部访客免登录展示，为防范 SVG 内嵌脚本引发存储型 XSS 风险，系统仅允许上传 `PNG`、`JPG`、`WebP`、`GIF` 位图格式。
