/*
 * @Author: zhp131468 249799138@qq.com
 * @Date: 2026-07-28 16:43:56
 * @LastEditors: zhp131468 249799138@qq.com
 * @LastEditTime: 2026-12-03 17:12:19
 * @Description: 文件描述
 * @FilePath: \vue3+AI+Demo\ai-chat-demo\src\env.d.ts
 */
/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}
declare module 'markdown-it'