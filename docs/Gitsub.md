# Gitsub 取文件的三种方式

最初的需求是从大仓库里拿出需要的部分。选择方案时先确定结果是否要保留 Git 工作区。

## 临时取用公开文件

在[网页](https://gitsub.ruikang.wang/)粘贴文件或目录链接。多个路径用同一仓库和同一版本，每行写一个。先看路径、总大小和提交号，再下载。单个文件保存原名，目录和多路径保留仓内层级，重叠选择只下载一次。

网页通过[提交列表](https://docs.github.com/en/rest/commits/commits#list-commits)把分支或标签解析到固定提交。沿路径逐层查询 Git 树，只对选中目录递归，避免为了一个小目录枚举整个仓库。复用相同的树请求。若 [Trees API](https://docs.github.com/en/rest/git/trees#get-a-tree) 标记结果不完整，立即停止。

确认下载后，从 raw.githubusercontent.com 并发读取最多四个文件。按 Git 对象格式核对长度和对象 ID。全部通过后在浏览器里生成 ZIP。压缩不可用时使用 ZIP 的存储模式。文件只在内存中组装，因此限制总量和文件数。取消、超时或其中一个请求失败都不交付残包。

## 本地取用或继续开发

浏览器遇到匿名 API 限流，或文件来自私有仓库时，用页面里的命令。生成命令无需访问 API。凭据由本机 Git 管理。

- `get` 在输出位置旁创建临时目录，先取浅层提交和树。逐项检查路径，按对象 ID 批量获取缺少的内容，用 `git cat-file --batch` 导出原始字节。避免 Git 工作区换行转换。全部成功后才将结果移到指定位置。
- `clone` 用 [cone 模式](https://git-scm.com/docs/git-sparse-checkout)保留可编辑工作区。根目录和祖先目录里的文件也会出现。单文件链接应使用 `get`。要处理符号链接、子模块或 LFS 时，在工作区执行相应的 Git 操作。

两条路径都使用 GitHub 仓库默认分支，除非用户明确指定版本。链接中的分支名有斜杠时，在分支栏或 `-b` 中提供完整名称。对有歧义的链接，直接填写仓库、分支、路径最稳妥。完整提交号需要支持 `git clone --revision` 的 Git。

## 最小复验

从[使用说明](../README.md)运行测试和构建。在新的输出位置比较下列结果。

1. 网页使用 Multiple paths，预览 `README.md` 和 `pkg/gitsub`，记录提交号，下载 ZIP。
2. 执行 `gitsub get -b <提交号> -o sample Thankyou-Cheems/Gitsub README.md pkg/gitsub`。递归比较 ZIP 文件名和字节，确认没有其他路径和 Git 元数据。
3. 在 `clone` 结果中确认上游、分支和所选目录。已有路径、错误路径和 API 截断都应明确失败。
