# MCP 工具定义生成器

用表单填写一个 MCP 工具，生成可直接使用的工具定义 JSON。导入已有定义后可以继续改，再重新生成。

仓库根目录就是这个工具，对应设计里的 `mcp-tool-definition-builder/`。

## 打开

双击 `index.html`。不需要安装依赖，也不需要启动服务。草稿写在这个浏览器的 localStorage 里，刷新后会读回来。

## 测试

```bash
npm test
```

或：

```bash
node --test tests/
```
