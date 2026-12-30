<template>
  <svg
    ref="art"
    class="shortcut-art"
    :class="{ 'shortcut-art--paused': !inView || hidden }"
    viewBox="0 0 240 200"
    aria-hidden="true"
    focusable="false"
  >
    <defs>
      <pattern :id="id + '-dots'" width="8" height="8" patternUnits="userSpaceOnUse">
        <circle cx="4" cy="4" r=".72" fill="currentColor" />
      </pattern>
      <radialGradient :id="id + '-fade'">
        <stop offset=".35" stop-color="white" />
        <stop offset="1" stop-color="white" stop-opacity="0" />
      </radialGradient>
      <mask :id="id + '-field'">
        <ellipse cx="120" cy="103" rx="125" ry="110" :fill="paint('fade')" />
      </mask>
      <linearGradient :id="id + '-pearl'" x2=".9" y2="1">
        <stop stop-color="var(--workbench-glass)" />
        <stop offset=".55" stop-color="var(--surface)" />
        <stop offset="1" stop-color="var(--workbench-glass)" />
      </linearGradient>
      <linearGradient :id="id + '-rim'" x2="1" y2=".45">
        <stop stop-color="var(--workbench-aqua)" />
        <stop offset=".38" stop-color="var(--workbench-mixer)" />
        <stop offset=".72" stop-color="var(--workbench-signal)" />
        <stop offset="1" stop-color="currentColor" />
      </linearGradient>
      <filter :id="id + '-blur'" x="-50%" y="-70%" width="200%" height="250%" color-interpolation-filters="sRGB">
        <feGaussianBlur stdDeviation="4" />
      </filter>
      <template v-if="props.kind === 'clone'">
        <linearGradient :id="id + '-beam'" x2="0" y2="1">
          <stop stop-color="var(--workbench-aqua)" stop-opacity="0" />
          <stop offset=".35" stop-color="var(--workbench-aqua)" stop-opacity=".36" />
          <stop offset=".65" stop-color="var(--workbench-aqua)" stop-opacity=".36" />
          <stop offset="1" stop-color="var(--workbench-aqua)" stop-opacity="0" />
        </linearGradient>
        <g :id="id + '-voiceprint'">
          <path
            d="M-46-2v4M-42-6V6M-38-4V4M-34-11V11M-30-15V15M-26-8V8M-22-5V5M-18-10V10M-14-7V7M-10-16V16M-6-20V20M-2-11V11M2-6V6M6-9V9M10-14V14M14-6V6M18-3V3M22-8V8M26-13V13M30-7V7M34-10V10M38-4V4M42-6V6M46-2V2"
            stroke="var(--workbench-aqua)"
            stroke-linecap="round"
            stroke-width="2.3"
          />
        </g>
      </template>
    </defs>

    <rect width="240" height="200" :fill="paint('dots')" :mask="paint('field')" opacity=".32" />
    <path d="M31 45h5m-2.5-2.5v5M202 170h5m-2.5-2.5v5" stroke="currentColor" opacity=".65" />
    <path :d="trace" stroke="currentColor" stroke-dasharray="2 3" stroke-width=".8" opacity=".6" />
    <path :d="trace" class="shortcut-art__trace" stroke="currentColor" pathLength="100" stroke-dasharray="7 93" />

    <!-- 浮动在屏幕坐标中进行，纸面投影和纸上的内容共用内层矩阵。 -->
    <template v-if="props.kind === 'new'">
      <rect
        x="-49"
        y="-62"
        width="98"
        height="124"
        rx="10"
        transform="matrix(.86 .46 -.79 .49 109 137)"
        fill="currentColor"
        opacity=".14"
      />
      <g v-for="(sheet, index) in sheets" :key="sheet.y" :transform="'translate(' + sheet.x + ' ' + sheet.y + ')'">
        <g class="shortcut-art__float" :style="{ animationDelay: sheet.delay }">
          <g transform="matrix(.86 .46 -.79 .49 0 0)">
            <rect
              x="-48"
              y="-60"
              width="96"
              height="120"
              rx="9"
              transform="translate(9 9)"
              class="shortcut-art__shadow"
              :filter="paint('blur')"
            />
            <rect
              x="-48"
              y="-60"
              width="96"
              height="120"
              rx="9"
              transform="translate(3 3)"
              fill="var(--side)"
              stroke="var(--edge)"
            />
            <rect x="-48" y="-60" width="96" height="120" rx="9" :fill="paint('pearl')" stroke="var(--edge)" />
            <g v-if="index === 2">
              <path d="M13-61h13v25l-6.5-4-6.5 4Z" fill="currentColor" opacity=".88" />
              <path d="M-29-26H5" stroke="currentColor" stroke-width="5" stroke-linecap="round" />
              <path d="M-29-9H27M-29 6H18" stroke="var(--ink)" stroke-width="4" stroke-linecap="round" />
              <path
                d="M-29 24h18"
                stroke="currentColor"
                stroke-width="4"
                stroke-linecap="round"
                stroke-dasharray="1 8"
              />
            </g>
          </g>
        </g>
      </g>
    </template>

    <template v-else-if="props.kind === 'clone'">
      <g v-for="plane in planes" :key="plane.y" :transform="'translate(' + plane.x + ' ' + plane.y + ')'">
        <g class="shortcut-art__float" :style="{ animationDelay: plane.delay }">
          <g transform="matrix(.88 .40 -.76 .53 0 0)">
            <rect
              x="-62"
              y="-44"
              width="124"
              height="88"
              rx="10"
              class="shortcut-art__shadow"
              transform="translate(10 11)"
              :filter="paint('blur')"
            />
            <rect
              x="-62"
              y="-44"
              width="124"
              height="88"
              rx="10"
              transform="translate(3 3)"
              fill="var(--side)"
              stroke="var(--edge)"
            />
            <rect
              x="-62"
              y="-44"
              width="124"
              height="88"
              rx="10"
              :fill="paint('pearl')"
              stroke="currentColor"
              stroke-opacity=".58"
            />
            <rect
              x="-58"
              y="-40"
              width="116"
              height="80"
              rx="8"
              fill="currentColor"
              fill-opacity=".055"
              stroke="var(--workbench-glass)"
              stroke-width="2"
            />
            <use :href="'#' + id + '-voiceprint'" />
          </g>
        </g>
      </g>
      <g transform="matrix(.88 .40 -.69 1 117 101)">
        <g class="shortcut-art__scan">
          <rect x="-7" y="-82" width="14" height="164" rx="7" :fill="paint('beam')" />
          <rect x="5" y="-85" width="1.5" height="170" :fill="paint('beam')" />
        </g>
      </g>
    </template>

    <g v-else class="shortcut-art__float">
      <g transform="matrix(.84 .36 -.78 .46 113 119)">
        <rect
          x="-75"
          y="-52"
          width="150"
          height="104"
          rx="13"
          class="shortcut-art__shadow"
          transform="translate(12 13)"
          :filter="paint('blur')"
        />
        <rect
          x="-75"
          y="-52"
          width="150"
          height="104"
          rx="13"
          transform="translate(5 5)"
          fill="var(--side)"
          stroke="var(--edge)"
        />
        <rect x="-75" y="-52" width="150" height="104" rx="13" :fill="paint('pearl')" stroke="var(--edge)" />
        <g v-for="(position, i) in [17, 29, 9]" :key="i" :transform="'translate(' + (-51 + i * 27) + ' 0)'">
          <path d="M0-6V36" stroke="var(--ink)" stroke-width="4" stroke-linecap="round" />
          <g class="shortcut-art__slider" :style="{ animationDelay: -i * 3 + 's' }">
            <circle cx="3" :cy="position + 3" r="8" fill="var(--side)" stroke="var(--edge)" />
            <circle :cy="position" r="8" fill="var(--workbench-glass)" stroke="var(--edge)" />
          </g>
        </g>
      </g>
      <g
        v-for="(height, i) in [32, 51, 72, 52, 31]"
        :key="i"
        :transform="'translate(' + (87 + 21 * i) + ' ' + (81 + 9 * i) + ')'"
      >
        <g
          class="shortcut-art__meter"
          :style="{ animationDelay: -i * 0.67 + 's', animationDuration: 3.8 + i * 0.32 + 's' }"
        >
          <path
            :d="'M0 0l11 5v-' + height + 'l-11-5Z'"
            fill="currentColor"
            fill-opacity=".32"
            stroke="currentColor"
            stroke-opacity=".7"
          />
          <path :d="'M11 5l5-3v-' + height + 'l-5 3Z'" fill="currentColor" opacity=".74" />
          <path :d="'M0 -' + height + 'l5-3 11 5-5 3Z'" fill="var(--edge)" stroke="currentColor" stroke-width=".65" />
        </g>
      </g>
    </g>

    <g
      v-if="props.kind !== 'clone'"
      :transform="props.kind === 'new' ? 'translate(173 150)' : 'translate(168 139) scale(.82)'"
    >
      <g class="shortcut-art__float" style="animation-delay: -3.4s">
        <ellipse cy="10" rx="35" ry="20" class="shortcut-art__shadow" :filter="paint('blur')" />
        <ellipse cy="4" rx="37" ry="23" fill="var(--side)" stroke="var(--edge)" />
        <ellipse rx="37" ry="23" :fill="paint('pearl')" :stroke="paint('rim')" stroke-width="1.25" />
        <ellipse rx="32" ry="19" :stroke="paint('rim')" opacity=".75" />
        <ellipse rx="27" ry="16" fill="var(--key)" stroke="currentColor" />
        <ellipse rx="23" ry="13" stroke="currentColor" stroke-width=".65" opacity=".65" />
        <path v-if="props.kind === 'new'" d="M-5-6Q-5-8-2-7L9-1Q11 0 9 1L-2 7Q-5 8-5 6Z" fill="var(--symbol)" />
        <path v-else d="M-9 4l8-8M0 4l8-8" stroke="var(--symbol)" stroke-width="3" stroke-linecap="round" />
      </g>
    </g>
  </svg>
</template>

<script setup lang="ts">
/**
 * 每个入口绘制一幅独立的装饰插画。
 */
interface Props {
  /**
   * 对应工作台的三个快捷入口。
   */
  kind: 'new' | 'clone' | 'audition';
}

const props = defineProps<Props>();
const id = useId();
const art = useTemplateRef<SVGSVGElement>('art');
const inView = ref(false);
const hidden = ref(false);
let observer: IntersectionObserver | undefined;

const sheets = [
  { x: 103, y: 129, delay: '-4.8s' },
  { x: 108, y: 105, delay: '-2.7s' },
  { x: 113, y: 81, delay: '-0.7s' },
];
const planes = [
  { x: 99, y: 134, delay: '-4s' },
  { x: 137, y: 77, delay: '-1s' },
];
const trace = computed(() =>
  props.kind === 'audition' ? 'M48 107L16 128Q9 133 18 139L92 183' : 'M36 100L8 119Q0 125 5 139Q6 147 16 152L89 190'
);
const paint = (name: string): string => 'url(#' + id + '-' + name + ')';

const handleVisibility = (): void => {
  hidden.value = document.hidden;
};

onMounted(() => {
  handleVisibility();
  document.addEventListener('visibilitychange', handleVisibility);
  observer = new IntersectionObserver(([entry]) => {
    inView.value = entry.isIntersecting;
  });
  if (art.value) observer.observe(art.value);
});

onBeforeUnmount(() => {
  observer?.disconnect();
  document.removeEventListener('visibilitychange', handleVisibility);
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
