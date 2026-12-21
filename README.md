# dsh-git

DeepSeek Harness Web 右栏 Git 面板：分支管理、提交历史、Diff 对比、提交与推拉。

![dsh-git 界面预览](./docs/preview.png)

## 安装

```sh
dsh plugin --profile web add @lidaiyue/dsh-git
```

重启 `dsh web` 并刷新页面即可使用。

## 快捷键

- `⌘9` / `Ctrl+9`：打开或收起 Git 面板
- `⌘T` / `Ctrl+T`：拉取当前仓库（`⌘⇧T` / `Ctrl+Shift+T` 拉取全部）
- `⌘K` / `Ctrl+K`：推送当前仓库（`⌘⇧K` / `Ctrl+Shift+K` 推送全部）
- `F4`：在 Diff 与源文件间切换
- `←` / `→` / `↑` / `↓`：在分支、提交历史、变更文件间导航

支持多仓库自动发现与 AI 生成提交信息；所有操作均限制在当前打开的工作区目录内。

## License

[MIT](LICENSE)
