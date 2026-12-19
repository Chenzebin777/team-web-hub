# 空地协同目标跟踪论文展示

汇总站有自己的 Git 仓库。成员可以继续维护各自的网页和仓库，汇总站负责维护统一入口。

## 目录结构

```text
frontend/
  web/       展示首页、网页目录和项目切换页
  members/   成员网页、仿真回放及目录配置
backend/
  server.py  Python 仿真接口和网站服务
build.mjs    构建前端，输出到 dist/
start.py     准备依赖并启动前后端
```

## 申请加入

登录 GitHub 后，[提交加入申请](https://github.com/Chenzebin777/team-web-hub/issues/new?template=join.yml)。申请会显示在仓库的 Issues 中。维护者审核后会发出协作者邀请，接受邀请即可提交网页。

## 收录一个网页

在 `frontend/members/` 下为每个人建一个目录。目录名使用小写字母、数字和连字符，例如 `frontend/members/zhang-san/`。每个人维护自己目录里的 `pages.json`，可以登记多条网页。

```json
{
  "member": "成员姓名",
  "pages": [
    {
      "title": "项目展示",
      "category": "项目演示",
      "description": "展示项目过程及结果。",
      "url": "https://example.com/project/"
    },
    {
      "title": "实验记录",
      "category": "学习笔记",
      "path": "experiment/index.html"
    }
  ]
}
```

- 已上线的网页填写 `url`。需要后端服务的项目可以独立部署并登记网址。
- 本地静态网页放在自己的 `site/` 目录下，保留图片、样式和脚本的相对路径。上面第二条例子的文件路径是 `frontend/members/zhang-san/site/experiment/index.html`。
- 网页标题 `title` 必填。`category` 和 `description` 可选。每条网页选择填写 `url` 或 `path`。
- 成员可以在自己的分支提交改动，再请仓库维护者合并。

## 预览与发布

在站点仓库根目录运行 `node build.mjs`（需要 Node.js 22 或更高版本），再打开 `dist/index.html`。构建会汇总所有成员的网页，并复制各自的静态资源。`dist/` 是可发布的静态站点目录，由构建生成。

成员把网页文件和 `pages.json` 一起提交到 GitHub，合并到 `main` 后，在 Render 的服务页选择 **Manual Deploy → Deploy latest commit**。发布后，网页目录会显示新入口。主站托管的演示可以在顶部切换，也可以单独打开。需要独立 Python 或 Node.js 后端的演示，可把服务部署在自己的网址，再通过 `url` 登记到同一个目录。目录卡片和演示下拉菜单会直接打开登记的网址。

## 运行 SCOPE 仿真实验

安装 Git、Node.js 22 或更新版本以及 Python 3.9 至 3.12 后，在仓库根目录运行：

```powershell
py -3.12 -B start.py
```

启动脚本构建站点，并在首次运行时下载固定版本的 SCOPE、作者预训练检查点和缺少的 CPU 依赖。浏览器打开 `http://127.0.0.1:8792/`，点「进入网页目录」后打开 SCOPE 论文演示，即可调参、运行和回放。已有本地 SCOPE 环境或训练检查点时，可以指定实际路径：

```powershell
py -3.12 -B start.py --scope-repo "C:/path/to/SCOPE" --checkpoint "D:/path/to/checkpoint"
```

自备检查点目录须包含 `DLinear.pt` 和 `UAV_Round_up/`，并来自可信来源。运行会加载固定权重进行二维仿真。前端和 API 使用同一地址。

### 给组员一个共同的 HTTPS 网址

```powershell
py -3.12 -B start.py --share --members member-one member-two
```

共享模式需要 OpenSSH 的 `ssh` 和 `ssh-keyscan`。把示例用户名换成实际组员的用户名。在终端中查看共享地址及本机的 `team-logins.csv` 路径，每位组员使用自己的账号和随机口令登录。私下向每位组员提供对应的一行口令。共享服务一次处理一轮仿真，每个账号只能读取和控制自己提交的回合。

共享地址需要主机保持联网并运行启动脚本。临时地址可能更换。长期共用地址可将同一 Python 服务和构建后的 `dist/` 部署到团队主机，通过启用 HTTPS 的反向代理访问。

### 部署固定网址

仓库根目录的 `Dockerfile` 会构建前端、安装 CPU 仿真依赖，并下载固定版本的 SCOPE 和作者预训练权重。部署到云端后，网页和仿真 API 由同一个 HTTPS 网址提供。

在 Render 中用此仓库创建 Docker Web Service。使用 `render.yaml` 的配置，或手动将健康检查路径设为 `/readyz`。在 Render 的 Secret Files 中将已有的 `team-access.json` 上传为 `scope-team-access.json`。通过 Blueprint 配置时，也可以把该文件内容设为 `SCOPE_TEAM_ACCESS` 环境变量。该文件位于 Windows 的 `%LOCALAPPDATA%\ScopeTeamHub`，只包含账号和口令摘要。分发给成员的明文口令留在本机。

服务上线后，使用平台分配的 `onrender.com` 地址。组员继续使用各自的账号和口令。免费实例闲置后会休眠，下一次访问时自动启动。服务每次运行一轮，用户可在网页下载本轮 JSON。

需要公开演示时，在服务的环境变量中设置 `SCOPE_PUBLIC=1` 后部署。访客可以直接打开网页、调参和运行仿真。每个浏览器会话只能读取和控制自己提交的回合。删除这个环境变量并重新部署即可恢复使用组员账号登录。
