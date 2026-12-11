<template>
  <div class="chat-container">
    <div class="chat-header">
      <h2>Vue3 AI 多模态流式对话与图像编辑 Demo</h2>
      <div class="header-btn">
        <el-button v-if="streaming" type="warning" size="small" @click="stopStream">停止输出</el-button>
        <el-button type="danger" size="small" @click="clearChat">清空对话</el-button>
      </div>
    </div>

    <div class="chat-content" ref="scrollRef" @scroll="handleScroll">
      <div v-for="(item, index) in chatList" :key="index" class="chat-item">
        <div v-if="item.role === 'user'" class="user-msg msg-box">
          <div class="msg-label">我</div>
          <div class="msg-text">
            <template v-if="item.imageUrl">
              <el-image
                class="chat-thumb"
                :src="item.imageUrl"
                fit="cover"
                :preview-src-list="[item.imageUrl]"
                preview-teleported
              />
            </template>
            <div v-if="item.content" class="msg-content">{{ item.content }}</div>
          </div>
        </div>

        <div v-else class="ai-msg msg-box">
          <div class="msg-label">AI助手</div>
          <div class="msg-text ai-content" @click="handleRenderedClick">
            <div
              v-if="item.loading && !item.content && !(item.images && item.images.length)"
              class="thinking-bubble"
              aria-busy="true"
            >
              <span class="thinking-text">正在思考</span>
              <span class="thinking-dots" aria-hidden="true"><i></i><i></i><i></i></span>
            </div>
            <div v-if="item.images && item.images.length" class="assistant-images">
              <el-image
                v-for="(img, imgIndex) in item.images"
                :key="`${index}-${imgIndex}`"
                class="assistant-image"
                :src="img"
                fit="contain"
                :preview-src-list="item.images"
                preview-teleported
              />
            </div>
            <div v-if="item.status" class="image-status">{{ item.status }}</div>
            <div class="markdown-body">
              <!-- 1. 已经排版好的历史块：完全静态，不参与重新渲染，性能极佳 -->
              <div
                v-for="(blockHtml, bIdx) in item.blocks || []"
                :key="'block-' + bIdx"
                v-html="blockHtml"
              ></div>
              <!-- 2. 正在打字的活动块：走极速纯文本或半截逻辑 -->
              <div
                v-if="item.content"
                v-html="renderMarkdown(item.content, { isStreaming: item.loading })"
              ></div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="chat-input">
      <div class="context-panel" :class="{ active: visualContextUrl }">
        <div class="context-left">
          <div class="context-label">{{ visualContextLabel }}</div>
          <div v-if="visualContextUrl" class="context-desc">
            继续发送文字会基于当前图片调用视觉模型。
          </div>
          <div v-else class="context-desc">未选择图片时，会走纯文本对话。</div>
        </div>
        <div class="context-actions">
          <el-image
            v-if="visualContextUrl"
            class="context-thumb"
            :src="visualContextUrl"
            fit="cover"
            :preview-src-list="[visualContextUrl]"
            preview-teleported
          />
          <el-button v-if="visualContextUrl" size="small" @click="switchToTextMode"
            >切回纯文本</el-button
          >
        </div>
      </div>

      <div v-if="selectedImage" class="image-preview-bar">
        <div class="preview-info">
          <el-image class="preview-thumb" :src="selectedImage.dataUrl" fit="cover" preview-teleported />
          <span class="preview-name">{{ selectedImage.name }}</span>
        </div>
        <el-button text type="danger" @click="removeSelectedImage">移除</el-button>
      </div>

      <el-input
        v-model="inputText"
        type="textarea"
        :rows="3"
        placeholder="输入内容回车发送，支持上传图片后做修图"
        @keyup.enter="handleSend"
        resize="none"
      />

      <div class="input-actions">
        <input
          ref="imageInputRef"
          class="hidden-file-input"
          type="file"
          accept="image/*"
          @change="handleImageChange"
        />
        <el-button @click="triggerImageSelect">上传图片</el-button>
        <el-button class="send-btn" type="primary" @click="handleSend" :loading="loading && !streaming">
          发送
        </el-button>
      </div>
    </div>

    <el-dialog v-model="previewVisible" width="80%" align-center class="image-preview-dialog">
      <img class="preview-image" :src="previewUrl" alt="图片预览" />
    </el-dialog>
  </div>
</template>

<script setup>
import { renderMarkdown } from '../utils/markdown';
import { computed, ref, nextTick, watch, onBeforeUnmount } from 'vue';
import MarkdownIt from 'markdown-it';
import { ElMessage } from 'element-plus';
import { request } from '../utils/request';

const scrollRef = ref(null);
const imageInputRef = ref(null);
const inputText = ref('');
const loading = ref(false);
const streaming = ref(false);
const chatList = ref([]);
const selectedImage = ref(null);
const editImageUrl = ref('');
const imageElapsed = ref(0);
let imageTimer = null;
const previewVisible = ref(false);
const previewUrl = ref('');
let abortController = null;
let shouldAutoScroll = true; // 标记是否应该自动滚动

const visualContextUrl = computed(() => selectedImage.value?.dataUrl || editImageUrl.value || '');
const visualContextLabel = computed(() => {
  if (selectedImage.value?.dataUrl) return '当前编辑源：本次上传图片';
  if (editImageUrl.value) return '当前编辑源：上一轮生成图片';
  return '当前模式：纯文本对话';
});

// 增加复制代码处理
const handleRenderedClick = async (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const copyBtn = target.closest('.md-code-copy');
  if (copyBtn) {
    event.stopPropagation(); // 阻止事件冒泡
    const raw = copyBtn.getAttribute('data-code') || '';

    let code = '';
    try {
      code = decodeURIComponent(raw);
    } catch {
      code = raw;
    }

    // 现代浏览器 API
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(code);
        ElMessage.success('代码已复制');
        return;
      } catch (err) {
        console.warn('Clipboard API 失败，尝试降级方案');
      }
    }

    // 降级方案（兼容 http 协议 / 内网 IP 访问等非安全环境）
    try {
      const ta = document.createElement('textarea');
      ta.value = code;
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const successful = document.execCommand('copy');
      document.body.removeChild(ta);

      if (successful) {
        ElMessage.success('代码已复制');
      } else {
        ElMessage.error('复制失败，请手动选择复制');
      }
    } catch (err) {
      ElMessage.error('复制失败，请手动选择复制');
    }
    return;
  }

  // 原有的图片预览逻辑
  const imageNode = target.closest('img.chat-image');
  if (imageNode) {
    const src = imageNode.getAttribute('data-src') || imageNode.getAttribute('src') || '';
    if (src) openPreview(src);
  }
};
const scrollToBottom = async () => {
  if (!shouldAutoScroll) return; // 只有当标记为 true 时才自动滚动

  await nextTick();
  if (scrollRef.value) {
    // 使用原生平滑滚动，浏览器底层会优化重排
    scrollRef.value.scrollTo({
      top: scrollRef.value.scrollHeight,
      behavior: 'auto' // 如果想平滑就改成 'smooth'，不过在打字机场景 'auto' 响应更及时
    });
  }
};

const handleScroll = () => {
  if (!scrollRef.value) return;

  // 检查是否已经滚动到底部（留 50px 的容差）
  const { scrollHeight, scrollTop, clientHeight } = scrollRef.value;
  const isAtBottom = scrollHeight - scrollTop - clientHeight < 50;

  shouldAutoScroll = isAtBottom;
};

const openPreview = (src) => {
  previewUrl.value = src;
  previewVisible.value = true;
};
watch(chatList, scrollToBottom, { deep: true });

const stopStream = () => {
  if (abortController) {
    abortController.abort();
    abortController = null;
  }
  streaming.value = false;
  loading.value = false;
};

const triggerImageSelect = () => {
  imageInputRef.value?.click();
};

const readFileAsDataUrl = (file) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
};

const handleImageChange = async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;

  if (!file.type.startsWith('image/')) {
    ElMessage.warning('请选择图片文件');
    event.target.value = '';
    return;
  }

  if (file.size > 10 * 1024 * 1024) {
    ElMessage.warning('图片不能大于 10MB');
    event.target.value = '';
    return;
  }

  try {
    const dataUrl = await readFileAsDataUrl(file);
    selectedImage.value = { file, name: file.name, dataUrl };
  } catch (err) {
    ElMessage.error('图片读取失败');
  } finally {
    event.target.value = '';
  }
};

const removeSelectedImage = () => {
  selectedImage.value = null;
};

const setEditImage = (url) => {
  editImageUrl.value = url || '';
};

const switchToTextMode = () => {
  removeSelectedImage();
  setEditImage('');
};
// 新增：智能切分完整的 Markdown 块
const extractAndRenderBlocks = (item) => {
  let text = item.content;
  if (!text) return;

  let newBlocksText = [];
  let inFence = false;
  let fenceChar = '';

  const lines = text.split('\n');
  let currentBlock = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const isLast = i === lines.length - 1;

    // 识别代码块边界
    const fMatch = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fMatch) {
      if (!inFence) {
        inFence = true;
        fenceChar = fMatch[1][0];
      } else if (fMatch[1][0] === fenceChar) {
        inFence = false;
      }
    }

    if (isLast) {
      currentBlock += line;
    } else {
      currentBlock += line + '\n';

      // 如果遇到空行，且不在代码块内部，说明一个完整的段落/代码块结束了
      if (!inFence && line.trim() === '' && currentBlock.trim() !== '') {
        newBlocksText.push(currentBlock);
        currentBlock = '';
        // 跳过后续多余的空行
        while (i + 1 < lines.length && lines[i + 1].trim() === '') {
          i++;
        }
      }
    }
  }

  // 将完整块直接渲染为静态 HTML 存入数组
  if (newBlocksText.length > 0) {
    if (!item.blocks) item.blocks = [];
    newBlocksText.forEach((t) => {
      // 注意：这里传 isStreaming: false，意味着立刻进行高亮和加行号
      item.blocks.push(renderMarkdown(t, { isStreaming: false }));
    });
    item.content = currentBlock;
  }
};
const parseSseChunk = (chunk, sseBuffer, onData) => {
  let buffer = sseBuffer + chunk;
  let frameEndIndex = buffer.indexOf('\n\n');

  while (frameEndIndex !== -1) {
    const frame = buffer.slice(0, frameEndIndex);
    buffer = buffer.slice(frameEndIndex + 2);

    const lines = frame.split(/\r?\n/);
    const dataLines = [];
    for (const line of lines) {
      if (line.startsWith('data:')) {
        let raw = line.substring(5);
        if (raw.startsWith(' ')) raw = raw.substring(1);
        dataLines.push(raw);
      }
    }

    if (dataLines.length > 0) {
      let rawPayload = dataLines.join('\n');

      // 🚀 核心修复：由于后端切片烂，可能会拼出 3 个以上的空行，强制折叠为 2 个（1个空行）
      rawPayload = rawPayload.replace(/\n{3,}/g, '\n\n');

      let payload = rawPayload;
      if (rawPayload.trim().startsWith('{') && rawPayload.trim().endsWith('}')) {
        try {
          const parsed = JSON.parse(rawPayload);
          payload = parsed.choices?.[0]?.delta?.content ?? parsed.content ?? rawPayload;
        } catch {}
      }

      if (payload) onData(payload);
    }

    frameEndIndex = buffer.indexOf('\n\n');
  }

  return buffer;
};
const sendTextChat = async (prompt) => {
  // 1. 提取历史聊天记录
  // 此时 handleSend 已经把当前用户消息加入 chatList
  const historyMessages = chatList.value
    .filter((item) => {
      // 只保留 user 和 assistant
      if (!['user', 'assistant'].includes(item.role)) {
        return false;
      }
      // 🚀 核心修复：优先使用 rawContent，防止因为分块渲染清空了 content 导致历史丢失
      const actualContent = item.role === 'assistant' ? (item.rawContent || item.content) : item.content;
      // 过滤掉空消息、正在生成的消息
      if (!actualContent || !actualContent.trim()) {
        return false;
      }

      // 只发送已经完成的 AI 消息
      if (item.role === 'assistant' && item.loading) {
        return false;
      }

      return true;
    })
    .slice(-40) // 最多保留最近 40 条消息，约 20 轮对话
    .map((item) => ({
      role: item.role,
      // 🚀 核心修复：这里同样使用 actualContent
      content: item.role === 'assistant' ? (item.rawContent || item.content) : item.content
    }));

  console.log('[聊天上下文]', historyMessages);

  // 2. 创建 AI 消息占位
  const aiMsgItem = {
    role: 'assistant',
    content: '',
    rawContent: '', // 🚀 新增：用于保存完整的纯文本回答，供下次上下文使用
    images: [],
    loading: true,
    status: ''
  };

  const msgIndex = chatList.value.length;
  chatList.value.push(aiMsgItem);

  let receivedText = '';
  let sseBuffer = '';
  let receivedFirstChunk = false;

  // 打字机效果
  let charQueue = [];
  let rafId = null;
  let isDone = false;
  let lastTime = 0;

  const displayNextChar = (timestamp) => {
    if (charQueue.length === 0) {
      rafId = null;
      // 只有当内容全部打完，且收到了后端结束信号，才将 loading 设为 false
      // 这保证了流式结束瞬间，代码块能完美切换到带行号的最终排版
      if (isDone) {
        // 流式结束时，把最后剩下的尾巴也切成完美的块
        const item = chatList.value[msgIndex];
        if (item.content) {
          if (!item.blocks) item.blocks = [];
          item.blocks.push(renderMarkdown(item.content, { isStreaming: false }));
          item.content = '';
        }
        item.loading = false;
      }
      return;
    }

    if (!lastTime) lastTime = timestamp;
    const elapsed = timestamp - lastTime;
    // 🚀 核心优化：动态判定是否需要“加速追赶”
    // 如果队列积压超过 300 字，或者当前已显示的文本超过 3000 字，进入“极速模式”
    const contentLen = chatList.value[msgIndex].content.length;
    const isUrgent = charQueue.length > 300 || contentLen > 3000;
    // 极速模式 16ms 刷新一次，普通模式 33ms 刷新一次
    if (elapsed > (isUrgent ? 16 : 33)) {
      lastTime = timestamp;

      let take = 1;
      // 极速模式：一次吐 100 个字，迅速追平进度，避免延迟
      if (isUrgent) take = Math.min(charQueue.length, 100);
      else {
      // 普通模式：根据积压量自适应速度
        const queueLen = charQueue.length;
        if (queueLen > 100) take = 10;
        else if (queueLen > 50) take = 5;
        else if (queueLen > 10) take = 3;
      }

      let chunk = '';
      const actualTake = Math.min(take, charQueue.length);
      for (let i = 0; i < actualTake; i++) chunk += charQueue.shift();

      chatList.value[msgIndex].content += chunk;

      // 🚀 核心调用：每次更新后，立刻检查有没有可以切分的完整段落
      extractAndRenderBlocks(chatList.value[msgIndex]);
    }
      // 使用 rAF 代替 setTimeout，与浏览器重绘同步，更丝滑
      // requestAnimationFrame是浏览器提供的一个专门用于动画和高频页面更新的 API
    rafId = requestAnimationFrame(displayNextChar);
  };
  const appendSseText = (textChunk) => {
    sseBuffer = parseSseChunk(textChunk, sseBuffer, (payload) => {
      if (payload === '[DONE]') {
        isDone = true;
        streaming.value = false;
        if (!rafId && charQueue.length === 0) {
          chatList.value[msgIndex].loading = false;
        }
        return;
      }

      if (!receivedFirstChunk) {
        receivedFirstChunk = true;
        // 注意：这里不把 loading 设为 false，因为我们还需要 loading 状态来判断是否处于流式中
      }

      // 🚀 新增：在给打字机塞字符的同时，后台悄悄记录完整的原始文本
      chatList.value[msgIndex].rawContent += payload;

      for (const char of payload) {
        charQueue.push(char);
      }

      if (!rafId) {
        lastTime = 0; // 重置计时器
        rafId = requestAnimationFrame(displayNextChar);
      }
    });
  };
  abortController = new AbortController();
  streaming.value = true;
  loading.value = true;

  try {
    await request.raw({
      url: '/stream-chat',
      method: 'post',

      // 关键修改：发送完整历史记录
      data: {
        messages: historyMessages
      },

      headers: {
        'Content-Type': 'application/json'
      },

      responseType: 'text',
      timeout: 0,
      signal: abortController.signal,

      onDownloadProgress: (progressEvent) => {
        const xhr = progressEvent.event?.target;
        const responseText = xhr?.responseText || '';

        const chunk = responseText.slice(receivedText.length);
        receivedText = responseText;

        if (chunk) {
          appendSseText(chunk);
        }
      }
    });

    // 处理剩余缓冲数据
    if (sseBuffer.trim()) {
      parseSseChunk(sseBuffer + '\n\n', '', (payload) => {
        if (payload === '[DONE]') {
          isDone = true;
          streaming.value = false;
          if (!rafId && charQueue.length === 0) {
            chatList.value[msgIndex].loading = false;
          }
          return;
        }

        for (const char of payload) {
          charQueue.push(char);
        }

        if (!rafId) {
          lastTime = 0; // 重置计时器
          rafId = requestAnimationFrame(displayNextChar);
        }
      });
    }
  } catch (err) {
    if (rafId) {
      cancelAnimationFrame(rafId);
    }
    throw err;
  }
};
const startImageTimer = () => {
  imageElapsed.value = 0;
  imageTimer = setInterval(() => {
    imageElapsed.value++;
  }, 1000);
};

const stopImageTimer = () => {
  if (imageTimer) {
    clearInterval(imageTimer);
    imageTimer = null;
  }
};

const sendImageEdit = async (prompt, imageDataUrl) => {
  const aiMsgItem = {
    role: 'assistant',
    content: '',
    rawContent: '', // 🚀 加上这个
    images: [],
    loading: true,
    status: '📤 图片上传完成'
  };
  chatList.value.push(aiMsgItem);
  const msgIndex = chatList.value.length - 1;
  startImageTimer();
  console.log('[状态1] 设置为上传完成', aiMsgItem.status);

  abortController = new AbortController();
  loading.value = true;
  streaming.value = false;

  // 立刻发起请求，不等待
  const responsePromise = request.post(
    '/image-edit',
    {
      prompt,
      image: imageDataUrl
    },
    {
      timeout: 120000,
      signal: abortController.signal
    }
  );

  // 在后台等 150ms 后再改状态
  setTimeout(() => {
    console.log('[状态2] 准备设置为生成中，当前值：', chatList.value[msgIndex].status);
    // 强制更新，通过赋值给chatList来触发Vue响应式
    chatList.value[msgIndex].status = '🎨 AI正在生成图片...';
    console.log('[状态2] 已设置为生成中，新值：', chatList.value[msgIndex].status);
  }, 150);

  try {
    const response = await responsePromise;
    console.log('[状态3] 设置为完成');
    const responseText = response?.text || '图片已生成';
    // 🚀 同步更新
    chatList.value[msgIndex].content = responseText;
    chatList.value[msgIndex].rawContent = responseText; 
    chatList.value[msgIndex].images = Array.isArray(response?.images) ? response.images : [];
    chatList.value[msgIndex].status = `✅ 图片生成完成，耗时 ${imageElapsed.value} 秒`;
    setEditImage(chatList.value[msgIndex].images[0] || imageDataUrl);
  } catch (err) {
    if (err.name !== 'AbortError') {
      console.log('[错误] 生成失败', err.message);
      chatList.value[msgIndex].status = '❌ 生成失败，请重试';
      chatList.value[msgIndex].content = err.message || '生成过程中出错';
    }
  } finally {
    chatList.value[msgIndex].loading = false;
    stopImageTimer();
    loading.value = false;
    abortController = null;
  }
};

const handleSend = async () => {
  const text = inputText.value.trim();
  const imageDataUrl = selectedImage.value?.dataUrl || editImageUrl.value || '';

  if (!text && !imageDataUrl) return;
  if (loading.value || streaming.value) return;

  shouldAutoScroll = true; // 重置自动滚动标记

  const displayText = text || '请帮我处理这张图片。';

  chatList.value.push({
    role: 'user',
    content: displayText,
    imageUrl: imageDataUrl
  });

  inputText.value = '';
  removeSelectedImage();
  scrollToBottom();

  loading.value = true;

  try {
    if (imageDataUrl) {
      await sendImageEdit(displayText, imageDataUrl);
    } else {
      await sendTextChat(displayText);
    }
  } catch (err) {
    if (err.name !== 'AbortError' && err.code !== 'ERR_CANCELED') {
      stopStream();
      const aiMsgItem = chatList.value[chatList.value.length - 1];
      if (aiMsgItem && aiMsgItem.role === 'assistant') {
        aiMsgItem.content = aiMsgItem.content || '连接失败，请检查后端服务是否启动。';
      }
      console.error('请求异常', err);
    }
  } finally {
    abortController = null;
    streaming.value = false;
    loading.value = false;
    // 兜底：把最后一条 assistant 的 loading 复位
    const last = chatList.value[chatList.value.length - 1];
    if (last && last.role === 'assistant' && last.loading) {
      last.loading = false;
    }
    // 内容完全接收后，强制滚动到底部
    await nextTick();
    if (scrollRef.value) {
      scrollRef.value.scrollTop = scrollRef.value.scrollHeight;
    }
  }
};
const clearChat = () => {
  stopStream();
  chatList.value = [];
  removeSelectedImage();
  setEditImage('');
  inputText.value = '';
};

onBeforeUnmount(() => {
  stopStream();
  stopImageTimer();
});
</script>
<style src="./markDown.css"></style>
<style scoped>
.chat-container {
  width: 100%;
  max-width: 900px;
  height: 100vh;
  overflow: hidden; /* 防止整个网页出现滚动条 */
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  border: 1px solid #e4e7ed;
}

.chat-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 20px;
  border-bottom: 1px solid #e4e7ed;
}

.header-btn {
  display: flex;
  gap: 8px;
}

.chat-content {
  flex: 1;
  overflow-y: auto; /* 只在内部滚动 */
  scroll-behavior: smooth; /* 让滚动更平滑 */
  padding: 16px;
  overflow-y: auto;
  background-color: #fafafa;
}

.chat-item {
  margin-bottom: 16px;
}

.msg-box {
  max-width: 70%;
}

.user-msg {
  margin-left: auto;
}

.ai-msg {
  margin-right: auto;
}

.msg-label {
  font-size: 12px;
  color: #999;
  margin-bottom: 4px;
}

.user-msg .msg-text {
  background-color: #409eff;
  color: #fff;
  padding: 10px 14px;
  border-radius: 8px 2px 8px 8px;
  white-space: pre-wrap;
}

.msg-content {
  margin-top: 8px;
  white-space: pre-wrap;
}

.ai-msg .msg-text {
  background-color: #fff;
  border: 1px solid #e4e7ed;
  padding: 10px 14px;
  border-radius: 2px 8px 8px 8px;
}

.ai-content {
  white-space: normal;
}

/* .markdown-body {
  white-space: pre-wrap;
} */
.assistant-images {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 12px;
  margin-bottom: 12px;
}

.assistant-image {
  width: 100%;
  min-height: 160px;
  border-radius: 10px;
  overflow: hidden;
  cursor: zoom-in;
}

.chat-thumb {
  width: 140px;
  height: 140px;
  border-radius: 8px;
  overflow: hidden;
  cursor: pointer;
  display: block;
}

.thinking-box {
  max-width: 260px;
}

.thinking-bubble {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-height: 48px;
  padding: 12px 16px;
}

.thinking-text {
  color: #1f2d3d;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.thinking-dots {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.thinking-dots i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #409eff;
  display: inline-block;
  animation: thinkingPulse 1s infinite ease-in-out;
}

.thinking-dots i:nth-child(2) {
  animation-delay: 0.15s;
}

.thinking-dots i:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes thinkingPulse {
  0%,
  80%,
  100% {
    transform: translateY(0) scale(0.65);
    opacity: 0.45;
  }
  40% {
    transform: translateY(-2px) scale(1);
    opacity: 1;
  }
}

.context-panel {
  width: stretch;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid #e4e7ed;
  border-radius: 10px;
  background: #fff;
}

.context-panel.active {
  border-color: #409eff;
  background: linear-gradient(180deg, #eef6ff 0%, #ffffff 100%);
}

.context-left {
  min-width: 0;
}

.context-label {
  font-size: 13px;
  font-weight: 600;
  color: #303133;
}

.context-desc {
  margin-top: 4px;
  font-size: 12px;
  color: #909399;
}

.context-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 0 0 auto;
}

.context-thumb {
  width: 42px;
  height: 42px;
  border-radius: 8px;
  overflow: hidden;
  cursor: zoom-in;
}

.image-preview-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
  padding: 10px 12px;
  border: 1px dashed #d9d9d9;
  border-radius: 10px;
  background: #fff;
}

.preview-info {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.preview-thumb {
  width: 48px;
  height: 48px;
  border-radius: 8px;
  overflow: hidden;
  flex: 0 0 auto;
}

.preview-name {
  font-size: 13px;
  color: #666;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat-input {
  padding: 12px 16px;
  border-top: 1px solid #e4e7ed;
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: flex-end;
}

.input-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  width: 100%;
}

.chat-input .el-textarea {
  width: 100%;
}

.send-btn {
  width: 90px;
}

.hidden-file-input {
  display: none;
}
:deep(img.chat-image) {
  display: block;
  max-width: 100%;
  height: auto;
  border-radius: 8px;
  cursor: zoom-in;
  margin: 8px 0;
}

:deep(a) {
  color: #409eff;
  word-break: break-all;
}

.image-preview-dialog :deep(.el-dialog__body) {
  display: flex;
  justify-content: center;
}

.preview-image {
  max-width: 100%;
  max-height: 80vh;
  object-fit: contain;
}
</style>

<style scoped>
.image-status {
  margin: 10px 16px;
  padding: 12px 16px;
  border-radius: 8px;
  background: #f0f9ff;
  color: #409eff;
  font-size: 14px;
  display: flex;
  justify-content: space-between;
}
</style>
