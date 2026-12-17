# 科创网页汇

汇总站有自己的 Git 仓库。成员可以继续维护各自的网页和仓库，汇总站负责维护统一入口。

## 目录结构

```text
frontend/
  web/       团队首页的 HTML、CSS 和 JavaScript
  members/   成员网页、仿真回放及首页目录配置
backend/
  server.py  Python 仿真接口和网站服务
build.mjs    构建前端，输出到 dist/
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

在 Sites 上重新发布后，访客会看到更新。若团队把仓库放到 GitHub 或其他 Git 平台，也可以在其静态托管中配置每次合并后运行 `node build.mjs` 并部署 `dist/`。

## 运行 SCOPE 仿真实验

打开首页的「SCOPE 多无人机仿真实验」。直接打开静态构建可以回放示例。启动 Python 服务后，同一个页面可以提交参数、查看仿真进度并回放新生成的轨迹。

在网站仓库根目录构建前端，然后用已经安装 SCOPE 依赖的 Python 3.9 环境启动服务。将下面两个路径替换为本机实际路径。

```powershell
node build.mjs
python -B backend/server.py --scope-repo "C:/path/to/SCOPE" --checkpoint "D:/path/to/checkpoint" --port 8792
```

SCOPE 目录须包含本地复现用的 `repro/interactive_server.py`。检查点目录须包含 `DLinear.pt` 和 `UAV_Round_up/`，由运行服务的人从可信来源准备。

浏览器打开 `http://127.0.0.1:8792/`。服务每次处理一轮二维仿真，使用所配置的检查点推理。前端和 API 使用同一地址。

团队共享时，把 Python 服务和构建后的 `dist/` 放在团队主机上，由已配置团队访问权限的 HTTPS 反向代理转发整个站点。现有静态托管可以继续提供示例回放。
