<template>
  <app-shell>
    <template #sidebar="{ isCollapsed }">
      <nav class="preview-nav" aria-label="组件分组">
        <template v-for="item in groups" :key="item.id">
          <div v-if="item.section" class="preview-nav__caption">{{ isCollapsed ? '' : item.section }}</div>
          <button
            class="preview-nav__item"
            type="button"
            :aria-label="item.name"
            :title="isCollapsed ? item.name : undefined"
            :aria-current="group === item.id ? 'page' : undefined"
            @click="handleGroup(item.id)"
          >
            <base-icon :icon="item.icon" :size="17" />
            <span v-if="!isCollapsed">{{ item.name }}</span>
          </button>
        </template>
      </nav>
    </template>
    <section class="preview">
      <header class="preview__head">
        <h1>{{ heading }}</h1>
        <span v-if="group === 'all'" class="preview__count">19 个组件</span>
        <div class="preview__tools">
          <base-button variant="ghost" icon="RotateCcw" @click="handleReset">重置示例</base-button>
          <base-segmented
            :model-value="themeMode"
            :options="themes"
            :disabled="isSaving"
            aria-label="主题"
            @update:model-value="handleTheme"
          >
            <template #default="{ option }">
              <base-icon :icon="option.value === 'dark' ? 'Moon' : 'Sun'" :size="15" />{{ option.label }}
            </template>
          </base-segmented>
        </div>
      </header>
      <div ref="scrollRef" class="preview__scroll">
        <div class="preview__grid">
          <template v-if="group === 'all' || group === 'actions'">
            <article class="preview__panel">
              <h2>按钮 <small>Button</small></h2>
              <div class="preview__row">
                <base-button variant="primary" icon="Plus" @click="handleDialog('create')">新建作品</base-button>
                <base-button icon="Upload" @click="handleNotify('info', '原稿导入示例')">导入</base-button>
                <base-button variant="ghost" @click="handleNotify('info', '已取消')">取消</base-button>
                <base-button variant="danger" @click="handleDialog('remove')">删除</base-button>
              </div>
              <div class="preview__row">
                <base-button
                  v-for="item in sizes"
                  :key="item.size"
                  :size="item.size"
                  @click="handleNotify('info', item.label + ' · ' + item.height + ' px')"
                  >{{ item.label }}</base-button
                >
              </div>
              <div class="preview__row">
                <base-button disabled>已禁用</base-button>
                <base-button loading>处理中</base-button>
                <base-button
                  variant="icon"
                  :aria-pressed="demo.favorite"
                  aria-label="收藏"
                  :class="{ preview__active: demo.favorite }"
                  icon="Bookmark"
                  @click="demo.favorite = !demo.favorite"
                />
                <base-button
                  variant="icon"
                  icon="Ellipsis"
                  aria-label="更多按钮"
                  @click="handleNotify('info', '更多操作')"
                />
              </div>
            </article>
            <article class="preview__panel">
              <h2>文本输入 <small>Input · Textarea</small></h2>
              <base-input
                v-model="demo.query"
                icon="Search"
                placeholder="搜索作品、角色或音色"
                aria-label="搜索作品"
                clearable
              />
              <div class="preview__pair">
                <base-input
                  v-model="demo.name"
                  aria-label="作品名称"
                  placeholder="作品名称"
                  maxlength="20"
                  clearable
                  :error="demo.name.trim() ? '' : '请输入作品名称'"
                />
                <base-input v-model="demo.readonlyText" aria-label="禁用输入框" disabled />
              </div>
              <base-textarea
                v-model="demo.line"
                :rows="2"
                aria-label="台词示例"
                placeholder="输入一段台词…"
                maxlength="150"
              />
            </article>
          </template>
          <template v-if="group === 'all' || group === 'choice'">
            <article class="preview__panel">
              <h2>选择控件 <small>Select · Segmented · Checkbox</small></h2>
              <div class="preview__pair">
                <base-select v-model="demo.voice" :options="voices" aria-label="声音类型" placeholder="选择声音类型" />
                <base-select v-model="demo.format" :options="formats" aria-label="导出格式" />
              </div>
              <base-segmented v-model="demo.scope" :options="scopes" aria-label="制作范围" />
              <div class="preview__row">
                <base-checkbox v-model="demo.silence">保留停顿</base-checkbox>
                <base-checkbox v-model="demo.normalize">音量均衡</base-checkbox>
                <base-checkbox v-model="demo.unavailable" disabled>已禁用</base-checkbox>
              </div>
            </article>
            <article class="preview__panel">
              <h2>开关与滑杆 <small>Switch · Slider</small></h2>
              <div class="preview__line">
                <label for="auto">自动播放下一段</label><base-switch id="auto" v-model="demo.auto" />
              </div>
              <div class="preview__line">
                <label for="loop">单段循环</label><base-switch id="loop" v-model="demo.loop" />
              </div>
              <div class="preview__line">
                <base-icon icon="Volume2" :size="17" /><base-slider
                  v-model="demo.volume"
                  aria-label="播放音量"
                /><output>{{ demo.volume }}%</output>
              </div>
              <div class="preview__line">
                <base-icon icon="AudioLines" :size="17" /><base-slider
                  v-model="demo.speed"
                  aria-label="播放速度"
                  :min="0.5"
                  :max="2"
                  :step="0.05"
                /><output>{{ demo.speed.toFixed(2) }}×</output>
              </div>
            </article>
          </template>
          <template v-if="group === 'all' || group === 'feedback'">
            <article class="preview__panel">
              <h2>提示与弹层 <small>Tooltip · Popover · Dialog</small></h2>
              <div class="preview__row">
                <base-tooltip text="按 Esc 收起提示">
                  <template #default="{ id }"
                    ><base-button :aria-describedby="id" icon="CircleHelp">悬停提示</base-button></template
                  >
                </base-tooltip>
                <base-popover>
                  <template #trigger="{ target }"
                    ><base-button icon="Settings2" :popovertarget="target">偏好设置</base-button></template
                  >
                  <template #default="{ close }">
                    <div class="preview__settings">
                      <strong>播放偏好</strong>
                      <div class="preview__line">
                        <label for="popup-loop">单段循环</label><base-switch id="popup-loop" v-model="demo.loop" />
                      </div>
                      <base-checkbox v-model="demo.normalize">音量均衡</base-checkbox>
                      <base-button size="sm" @click="close">完成</base-button>
                    </div>
                  </template>
                </base-popover>
                <base-button @click="handleDialog('create')">打开对话框</base-button>
              </div>
              <div class="preview__row">
                <base-button
                  v-for="notice in notices"
                  :key="notice.tone"
                  size="sm"
                  @click="handleNotify(notice.tone, notice.message)"
                  >{{ notice.label }}提示</base-button
                >
              </div>
            </article>
            <article class="preview__panel">
              <h2>状态反馈 <small>Badge · Loading · Toast</small></h2>
              <div class="preview__row">
                <base-badge>草稿</base-badge>
                <base-badge tone="info"><base-loading :size="13" />生成中</base-badge>
                <base-badge tone="success"><base-icon icon="CircleCheck" :size="13" />已完成</base-badge>
                <base-badge tone="warning">待确认</base-badge>
                <base-badge tone="danger">失败</base-badge>
              </div>
              <div class="preview__row">
                <base-loading :size="14" /><base-loading :size="18" /><base-loading
                  :size="24"
                  class="preview__active"
                />
                <base-button size="sm" :loading="isPending" @click="handleLoad">{{
                  isPending ? '正在处理' : '模拟加载'
                }}</base-button>
              </div>
            </article>
            <article class="preview__panel preview__panel--full">
              <h2>星光加载 <small>Spark Loading</small></h2>
              <div class="preview__sparks">
                <div class="preview__row">
                  <base-spark-loading />
                  默认 <small>24 px · 2 s</small>
                </div>
                <div class="preview__row">
                  <base-spark-loading :size="36" label="" />
                  正在处理音色 <small>36 px · 2 s</small>
                </div>
                <div class="preview__row">
                  <base-spark-loading color="var(--status-info)" :duration="1200" label="" />
                  快速 <small>24 px · 1.2 s</small>
                </div>
              </div>
            </article>
          </template>
          <article v-if="group === 'all' || group === 'prompt'" class="preview__panel preview__panel--full">
            <h2>AI 输入栏 <small>AI Prompt Bar</small></h2>
            <prompt-preview :key="previewKey" />
          </article>
          <template v-if="group === 'all' || group === 'style'">
            <article class="preview__panel preview__panel--full">
              <h2>主色色阶 <small>--color-primary</small></h2>
              <div class="preview__ramp">
                <div v-for="step in primaryRamp" :key="step.key" :title="step.key">
                  <span :style="{ background: 'var(' + step.key + ')' }"></span>
                  {{ step.label }}
                </div>
              </div>
            </article>
            <article class="preview__panel">
              <h2>主题色板 <small>Color</small></h2>
              <div class="preview__colors">
                <div v-for="color in colors" :key="color.key">
                  <span :style="{ background: 'var(--' + color.key + ')' }"></span>{{ color.label }}
                </div>
              </div>
            </article>
            <article class="preview__panel">
              <h2>文字层级 <small>Typography</small></h2>
              <div v-for="(sample, i) in textSamples" :key="sample" class="preview__line">
                <span :style="{ fontSize: 'var(--font-size-' + sample + ')', fontWeight: i < 2 ? 600 : 400 }"
                  >半间古屋 · SoundRipple</span
                >
                <output>{{ [20, 16, 14, 13, 12][i] }} px</output>
              </div>
            </article>
          </template>
          <article v-if="group === 'all' || group === 'icons'" class="preview__panel preview__panel--full">
            <h2>线性图标 <small>Icon</small></h2>
            <div class="preview__icons">
              <base-tooltip v-for="name in iconNames" :key="name" :text="name">
                <base-button variant="icon" size="lg" :aria-label="name" @click="handleNotify('info', name)">
                  <base-icon :icon="name" :size="19" />
                </base-button>
              </base-tooltip>
            </div>
          </article>
        </div>
      </div>
    </section>

    <render-preview :key="previewKey" :name="demo.name" />
    <base-dialog v-model="isOpen" :title="isRemoving ? '删除作品' : '新建作品'">
      <template v-if="isRemoving">确定删除「{{ demo.name || '未命名作品' }}」吗？只会清空预览页中的作品名称。</template>
      <div v-else class="preview__settings">
        <label for="work-name">作品名称</label>
        <base-input
          id="work-name"
          v-model="draft"
          placeholder="输入名称"
          maxlength="20"
          autofocus
          clearable
          @keydown.enter="handleConfirm"
        />
      </div>
      <template #footer>
        <base-button @click="isOpen = false">取消</base-button>
        <base-button
          :variant="isRemoving ? 'danger' : 'primary'"
          :disabled="!isRemoving && !draft.trim()"
          @click="handleConfirm"
          >{{ isRemoving ? '确认删除' : '创建' }}</base-button
        >
      </template>
    </base-dialog>
    <base-toast :key="noticeId" v-model="message" :tone="tone" />
  </app-shell>
</template>

<script setup lang="ts">
import AppShell from '@/layouts/index.vue';
import PromptPreview from './prompt-preview.vue';
import RenderPreview from './render-preview.vue';
import { useTheme } from '@/composables';
import { icons } from '@/constants';
import type { FeedbackTone } from '@/types';

const { themeMode, toggleTheme, isSaving } = useTheme();

const groups = [
  { id: 'all', name: '组件总览', icon: 'LayoutGrid', section: '组件预览' },
  { id: 'actions', name: '按钮与输入', icon: 'MousePointer2', section: '' },
  { id: 'choice', name: '选择与调节', icon: 'SlidersHorizontal', section: '' },
  { id: 'feedback', name: '弹层与反馈', icon: 'Bell', section: '' },
  { id: 'prompt', name: 'AI 输入栏', icon: 'Sparkles', section: '业务组件' },
  { id: 'style', name: '色彩与排版', icon: 'Palette', section: '设计基础' },
  { id: 'icons', name: '图标库', icon: 'SquareMousePointer', section: '' },
] as const;

const themes = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

const sizes = [
  { size: 'sm', label: '小尺寸', height: 28 },
  { size: 'md', label: '默认尺寸', height: 34 },
  { size: 'lg', label: '大尺寸', height: 40 },
] as const;

const voices = [
  { value: 'narrator', label: '旁白 · 沉稳男声' },
  { value: 'hero', label: '男主 · 清朗青年' },
  { value: 'guest', label: '女声 · 温柔知性' },
  { value: 'custom', label: '自定义音色', disabled: true },
];

const formats = [
  { value: 'wav', label: 'WAV 无损' },
  { value: 'mp3', label: 'MP3 标准' },
];

const scopes = [
  { value: 'line', label: '当前台词' },
  { value: 'scene', label: '选中段落' },
  { value: 'all', label: '整集制作' },
];

const notices = [
  { tone: 'success', label: '成功', message: '作品已保存' },
  { tone: 'info', label: '信息', message: '已加入制作队列' },
  { tone: 'warning', label: '警告', message: '还有角色未分配音色' },
  { tone: 'danger', label: '错误', message: '生成失败，请重试' },
] as const;

const steps = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const primaryRamp = [
  ...steps.map((step) => ({ key: `--color-primary-light-${step}`, label: `L${step}` })).reverse(),
  { key: '--color-primary', label: '主色' },
  ...steps.map((step) => ({ key: `--color-primary-dark-${step}`, label: `D${step}` })),
];

const colors = [
  { key: 'color-primary', label: '品牌色' },
  { key: 'status-success', label: '成功' },
  { key: 'status-info', label: '信息' },
  { key: 'status-warning', label: '警告' },
  { key: 'status-danger', label: '错误' },
  { key: 'text-primary', label: '正文' },
  { key: 'text-secondary', label: '次要文字' },
  { key: 'bg-shell', label: '外壳' },
  { key: 'bg-workspace', label: '工作区' },
  { key: 'border-control', label: '描边' },
];

const textSamples = ['xl', 'lg', 'base', 'md', 'sm'];
const iconNames = Object.keys(icons) as (keyof typeof icons)[];

const createDemo = () => ({
  query: '',
  name: '半间古屋',
  readonlyText: '禁用输入框',
  line: '雨落在屋檐上，风从半扇旧木门里吹了进来。',
  voice: 'narrator',
  format: 'wav',
  scope: 'scene',
  volume: 68,
  speed: 1,
  auto: true,
  loop: false,
  silence: true,
  normalize: false,
  unavailable: false,
  favorite: false,
});

const demo = reactive(createDemo());
const group = ref('all');
const previewKey = ref(0);

const isOpen = ref(false);
const isRemoving = ref(false);
const draft = ref('');

const message = ref('');
const noticeId = ref(0);
const tone = ref<FeedbackTone>('info');
const isPending = ref(false);
const scrollRef = useTemplateRef<HTMLElement>('scrollRef');

let timer: ReturnType<typeof setTimeout> | undefined;

const heading = computed(() => groups.find((item) => item.id === group.value)?.name);

const handleGroup = (id: string): void => {
  group.value = id;
  scrollRef.value?.scrollTo(0, 0);
};

const handleTheme = (mode: string): void => {
  if (themeMode.value !== mode) void toggleTheme();
};

const handleNotify = (kind: FeedbackTone, text: string): void => {
  tone.value = kind;
  message.value = text;
  noticeId.value++;
};

const handleLoad = (): void => {
  isPending.value = true;
  timer = setTimeout(() => {
    isPending.value = false;
    handleNotify('success', '加载完成');
  }, 1400);
};

const handleDialog = (remove: 'create' | 'remove'): void => {
  isRemoving.value = remove === 'remove';
  draft.value = '';
  isOpen.value = true;
};

const handleConfirm = (event: KeyboardEvent | MouseEvent): void => {
  if (event instanceof KeyboardEvent && event.isComposing) return;
  if (!isRemoving.value && !draft.value.trim()) return;
  demo.name = isRemoving.value ? '' : draft.value.trim();
  isOpen.value = false;
  handleNotify('success', isRemoving.value ? '已清空作品名称' : '作品名称已更新');
};

const handleReset = (): void => {
  clearTimeout(timer);
  previewKey.value++;
  isPending.value = false;
  Object.assign(demo, createDemo());
  handleNotify('info', '示例已重置');
};

onBeforeUnmount(() => clearTimeout(timer));
</script>

<style lang="scss" src="./index.scss" scoped></style>
