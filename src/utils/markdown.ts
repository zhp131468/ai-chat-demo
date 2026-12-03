import MarkdownIt from 'markdown-it';
import hljs from 'highlight.js';
import 'highlight.js/styles/atom-one-dark.css';
// ================= 1. markdown-it 实例 =================
const md = new MarkdownIt({
  html: false,
  breaks: false, // 🚀 关键：关闭自动换行，防止代码块被多余 <br> 撑大
  linkify: true,
});

const escapeHtml = md.utils.escapeHtml;

// ================= 2. 代码块：高亮 + 语言标签 + 复制按钮 =================
md.renderer.rules.fence = (tokens: any[], idx: number, _options: any, env: any) => {
  const token = tokens[idx];
  const info = (token.info || '').trim();
  const lang = info.split(/\s+/)[0] || '';
  const isStreaming = env?.isStreaming || false;
  
  let code = token.content.replace(/^\n+|\n+$/g, '');
  code = code.replace(/[\u00A0\u3000]/g, ' ');

  // 智能去除全局公共缩进
  const lines = code.split('\n');
  let minIndent = Infinity;
  for (const line of lines) {
    if (line.trim() === '') continue;
    const indent = line.match(/^[ \t]*/)?.[0].length || 0;
    if (indent < minIndent) minIndent = indent;
  }
  if (minIndent > 0 && minIndent !== Infinity) {
    code = lines.map((line: string) => line.slice(minIndent)).join('\n');
  }

  let highlighted = '';
  let displayLang = lang || 'text';

  // 🚀 核心优化 1：流式输出期间，直接跳过极其耗时的语法高亮！
  if (isStreaming) {
    highlighted = escapeHtml(code);
  } else {
    // 仅当流式结束，才进行一次完整的语法高亮
    if (lang && hljs.getLanguage(lang)) {
      try {
        highlighted = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
      } catch {
        highlighted = escapeHtml(code);
      }
    } else {
      try {
        const auto = hljs.highlightAuto(code);
        highlighted = auto.value;
        if (!lang && auto.language) displayLang = auto.language;
      } catch {
        highlighted = escapeHtml(code);
      }
    }
  }

  const raw = encodeURIComponent(code);

  let bodyHtml = '';
  if (isStreaming) {
    bodyHtml = highlighted;
  } else {
    // 结束后才生成行号排版
    bodyHtml = highlighted.split('\n').map((line, i) => {
      const content = line.trim() === '' ? '&nbsp;' : line;
      return `<div class="code-line">
        <span class="code-line-num">${i + 1}</span>
        <span class="code-line-content">${content}</span>
      </div>`;
    }).join('');
  }

  return `<div class="md-code-block">
    <div class="md-code-header">
      <span class="md-code-lang">${escapeHtml(displayLang)}</span>
      <button type="button" class="md-code-copy" data-code="${raw}">复制</button>
    </div>
    <pre class="md-code-pre"><code class="hljs language-${escapeHtml(displayLang)}">${bodyHtml}</code></pre>
  </div>`;
};
md.renderer.rules.code_inline = (tokens: any[], idx: number) => {
  return `<code class="md-inline-code">${escapeHtml(tokens[idx].content)}</code>`;
};

// ================= 3. 流式补全 =================
/**
 * 在流式输出过程中，把未闭合的 markdown 语法临时补全，
 * 让每一帧都能渲染出正确的结构，避免代码块闪烁、** 显示成星号。
*/
export function completeMarkdown(raw: string) {
  if (!raw) return '';
  let text = raw.replace(/\r\n/g, '\n');
  
  // 强制修复：如果被后端拼成了一行，这里强行断开
  text = text.replace(/([^\n])```/g, '$1\n```');

  const FENCE_RE = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/;
  const lines = text.split('\n');
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i++) {
    const m = FENCE_RE.exec(lines[i]);
    if (inFence) {
      if (m && m[1][0] === fenceChar && m[1].length >= fenceLen && m[2].trim() === '') {
        inFence = false;
      }
    } else if (m) {
      if (m[1][0] === '`' && m[2].includes('`')) continue;
      inFence = true;
      fenceChar = m[1][0];
      fenceLen = m[1].length;
    }
  }

  if (inFence) {
    text += '\n' + fenceChar.repeat(fenceLen);
  }

  return text;
}
// ================= 4. 对外统一入口 =================
// 修改 renderMarkdown 签名，接收 env
export function renderMarkdown(raw: string, env: any = {}) {
  if (!raw) return '';

  // 🚀 终极性能杀手锏：如果是流式打字机期间，不使用 markdown-it！
  // 因为 markdown-it 对长文本解析会产生大量标签，导致 DOM 节点爆炸（十几万个），引发布局卡死。
  // 在流式期间，我们只做极其轻量的 HTML 转义和换行处理。
  if (env.isStreaming) {
    let html = raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    // 简单处理代码块（保留黑底，但不去高亮不去切分行号，极大降低 DOM 数量）
    html = html.replace(/```(.*?)\n([\s\S]*?)(```|$)/g, (_, _lang, code) => {
      return `<pre class="md-code-pre streaming"><code>${code}</code></pre>`;
    });

    // 处理普通换行
    html = html.replace(/\n/g, '<br/>');
    
    // 返回极简结构，此时 DOM 节点极少，打字速度起飞
    return `<div class="streaming-text">${html}</div>`;
  }

  // 流式结束，瞬间全量解析为完美的 Markdown 并高亮，替换上面的极简文本
  return md.render(completeMarkdown(raw));
}
export { md };