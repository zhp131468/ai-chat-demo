<!--
 * @Author: zhp131468 249799138@qq.com
 * @Date: 2026-07-24 14:39:58
 * @LastEditors: zhp131468 249799138@qq.com
 * @LastEditTime: 2026-12-10 22:57:19
 * @Description: 文件描述
 * @FilePath: \vue3+AI+Demo\ai-chat-demo\README.md
-->
# AI 多模态流式对话与图像编辑Web应用的简单项目

###### 这是一个基于 Vue 3 + TypeScript + Vite 的简单项目，用于实现一个简单的 AI 多模态流式对话与图像编辑Web应用。用户可以在应用中与AI进行对话，也可以上传图像进行编辑。应用的前端使用Vue 3 + TypeScript + Vite，后端使用Node.js + Express。

## [应用演示地址][demoLine]

[demoLine]: https://ai-chat-demo-ai-chat-demo-d2grk61k0429aa81e.webapps.tcloudbase.com/
## ⚡架构图
![架构图](./src/assets/jiagou.png)
<br><br><br><br>

## ⚡ 时序图
![时序图](./src/assets/zhouqi.png)
<br><br><br><br>

## ⚡ 流式渲染性能对比 (Performance)
> 注：以下两图录制于连续输出数千字长文（含大量代码块）的场景。由于两次模型返回的代码量不同，绝对节点数存在差异，但**主线程的负载表现**产生了质的飞跃。

传统方案（每帧全量 `markdown-it` 解析 + `highlight.js` 高亮）会导致主线程被严重阻塞。本项目采用**活动块极简渲染 + 完整块静态化**策略：


| 核心指标 | 优化前 (全量渲染) | 优化后 (分层渲染) | 优化成果 |
| :--- | :--- | :--- | :--- |
| **DOM 节点数** | 峰值 ~131,479 | 峰值 ~25,636 | **减少约 80%** |
| **JS 堆内存** | 峰值 209 MB | 峰值 87.7 MB | **降低 58%** |
| **监听器数量** | 峰值 410 个 | 峰值 158 个 | **减少 61%** |
| **主线程表现** | 满屏红色长任务，严重掉帧 | 长任务极少，保持流畅交互 | **消除打字卡顿,UI 保持 60fps** |
| **内存回收** | 持续飙升，GC 压力巨大 | 呈锯齿状波动，**GC 正常回收** | **杜绝长对话内存泄漏** |

<br/>

<details>
<summary>👉 点击展开：Chrome DevTools 性能测试对比图 (建议点击放大查看)</summary>

**1. 优化前：每帧全量 Markdown 渲染 (Before)**
> 随着流式文本增加，DOM 节点疯狂暴涨，内存持续飙升，主线程产生大量红色长任务导致阻塞。
![Before](./src/assets/xingneng1.png)

**2. 优化后：活动块极简 + 完整块静态化 (After)**
> 极大降低了 DOM 节点和内存压力，内存有规律的回落，主线程不再被长任务阻塞，输入框和滚动保持 60fps 流畅。
![After](./src/assets/xingnenng2.png)

</details>

