---
id: api-lab.common.faq
title: CORS 报错、导入受限项与 Mock 410 排查
type: faq
feature: api-lab
scope: end-user
locale: zh
aliases:
  - 为什么请求提示 CORS 被浏览器拦截
  - 导入 OpenAPI 报远程 ref 被拒绝怎么办
  - Mock 接口返回 410 Gone 是什么原因
related_tools: [getDashboard, compareSpec, listMockCoverage]
related_pages: [application]
prerequisites:
  - 已在工作台打开接口调试应用
negative:
  - 遇 CORS 拒绝时不会自动切换代理，需由管理员明确配置或目标服务放通
  - 暂停或过期的 Mock 路由立即拒绝返回样例，不会继续服务
last_verified: v1.11.0
---

# CORS 报错、导入受限项与 Mock 410 排查

## 为什么浏览器直连报 CORS 错误？
默认模式由浏览器直接向业务接口发请求。当目标服务未返回允许当前来源的 `Access-Control-Allow-Origin` 响应头，或未放行 `OPTIONS` 预检请求时，浏览器会拒绝读取响应。此时系统会明确展示原因并停止，不会擅自转发。解决途径：
- 推荐：在目标测试/预发服务为当前工作台域名放行 CORS；
- 受控备选：由接口调试管理员在「环境」抽屉中，为该**已显式登记的服务基址**开启「白名单服务端安全转发」开关。

## 为什么 OpenAPI 导入报远程 `$ref` 被拒绝？
为防范 SSRF 与外部资源泄露，系统仅解析同文档本地引用（以 `#/` 开头）。若规范中包含 `http://`、`https://` 或外部文件路径引用，请先在本地使用打包工具内联后再导入。

## 为什么 Postman 脚本没有生效？
出于执行安全边界，系统从不运行外部集合中的 `prerequest` 或 `test` JavaScript 代码。导入预览和导入记录中都会列出被跳过的脚本位置与行数，便于团队改用环境变量模板或示例结构对比。

## 为什么调用静态 Mock 返回 410 Gone？
当 Mock 路由处于「已暂停（paused）」或「已到期（expired）」状态时，引擎会立即返回 `410 Gone` 并拒绝返回样例，防止过期契约继续误导联调。请前往「Mock」页签核对状态与过期时间后重新启用。
