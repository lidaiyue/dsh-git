# dsh-git

为 DeepSeek Harness Web 右栏提供独立的 Git 面板：分支与历史、diff、提交、拉取、推送。

## 安装

```sh
dsh plugin --profile web add @lidaiyue/dsh-git
```

装完重启 `dsh web`，再刷新页面。

## 使用

- `⌘3` / `Ctrl+3`：打开或关闭 Git 面板（右侧栏标签页）
- `⌘T` / `Ctrl+T`：拉取当前仓库；`⌘⇧T` / `Ctrl+Shift+T`：拉取全部仓库
- `⌘K` / `Ctrl+K`：推送当前仓库；`⌘⇧K` / `Ctrl+Shift+K`：推送全部仓库
- `F4`：在 diff 中跳到对应文件
- 方向键：`←` / `→` 在分支树、提交记录、变更文件之间切换；`↑` / `↓` 在当前区内移动

工作区根如果是仓库会管理它；下一层各自带 `.git` 的目录也会列出，可在面板里切换。提交信息支持通过当前会话模型生成。

只访问宿主已经打开的工作区目录；其它目录的请求会在动任何文件前拒绝。

## License

[MIT](LICENSE)
