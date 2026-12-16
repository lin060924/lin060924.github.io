# 图片与原型资源目录（assets/）

本目录用于存放作品集项目中引用的本地图片（例如产品原型图、竞品截图、业务流程图、页面效果截图）。

## 使用建议

1. **推荐格式**：优先使用 `.svg`（矢量清晰、体积小）、`.png` 或 `.webp`。
2. **命名规范**：使用小写英文和连字符，例如 `prd-checkout-flow.png`、`competitor-matrix.png`，避免中文空格或个人敏感信息出现在图片中。
3. **在 `data/portfolio.js` 中引用**：
   在对应项目 `tabs` 的 `blocks` 中添加一条 `image` 块即可，详情页支持点击图片放大查看：

```js
{
  type: "image",
  src: "assets/你的图片文件名.png",
  alt: "图片替代说明",
  caption: "图注说明（会显示在图片下方）"
}
```
