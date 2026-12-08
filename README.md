# 校园线上点餐服务平台（课程原型 v1.1）

按《校园线上点餐服务平台需求分析报告》实现的可运行原型：学生点餐端、档口商家端、配送端、后勤审核后台、平台管理后台五类角色，支付全部为模拟流程。

- 技术栈：Python 标准库（`http.server` + `sqlite3`）+ 原生 JS 单页应用，**零第三方依赖**
- 数据：SQLite 单文件（首次启动自动建表并写入演示数据）
- 需求逐条对照见 `需求对照表.md`

## 本地运行

```bash
python server.py
# 打开 http://127.0.0.1:8848
```

Windows 也可双击 `启动点餐平台.bat`，或双击免安装程序 `校园点餐平台.exe`。

## 演示账号（密码均为 `123456`）

| 角色 | 账号 |
| --- | --- |
| 学生 | student / student2 |
| 商家 | shop1 ~ shop7 |
| 配送员 | courier / courier2 |
| 审核员 | reviewer |
| 管理员 | admin |

## 部署到云平台（Render 免费层）

仓库里已带 `render.yaml`、`Procfile`、`requirements.txt`，服务端会读取平台注入的 `PORT`。

1. 把本目录内容推到 GitHub 仓库（根目录即本目录）。
2. Render → New → Blueprint，选该仓库；或 New → Web Service 手动填 Start Command `python server.py`。
3. 环境变量（可选）：`ORDER_HOST=0.0.0.0`、`PORT` 由平台注入。
4. 部署完成后访问 `https://<服务名>.onrender.com`。

注意事项：

- 免费实例 15 分钟无访问会休眠，再次访问需等 30–50 秒唤醒。
- 免费实例文件系统是临时的，**重启/重新部署会重置数据库**（回到演示数据）。需要保留数据时挂载 Disk（约 1 美元/月），并设置环境变量 `DB_PATH=/data/campus_order.db`、`UPLOAD_DIR=/data/uploads`。

## 目录结构

```
server.py            后端（路由、鉴权、订单状态机、SQLite）
static/index.html    页面骨架
static/app.js        前端逻辑（角色导航、视图、事件）
static/style.css     样式
static/uploads/      图片上传目录
render.yaml          Render 部署配置
Dockerfile           云服务器容器化
test_flow.py         端到端接口自测（23 步）
test_v11.py          v1.1 新功能自测（24 项）
```

## 说明

本项目仅用于课程设计与答辩演示，不涉及真实支付与真实资金流转。
