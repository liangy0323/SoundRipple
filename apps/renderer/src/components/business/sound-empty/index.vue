<template>
  <div class="sound-empty">
    <svg
      class="sound-empty__art"
      :class="{ 'sound-empty__art--characters': props.illustration === 'characters' }"
      :style="{ color: props.color }"
      :width="props.size"
      viewBox="0 0 288 192"
      aria-hidden="true"
      focusable="false"
    >
      <template v-if="props.illustration === 'characters'">
        <defs>
          <linearGradient :id="id + '-card'" x2="1" y2="1">
            <stop :stop-color="props.color ?? 'var(--color-mint)'" />
            <stop offset="1" stop-color="var(--shade)" />
          </linearGradient>
          <pattern :id="id + '-dots'" width="14" height="14" patternUnits="userSpaceOnUse">
            <circle cx="7" cy="7" r="1.3" fill="currentColor" />
          </pattern>
          <g :id="id + '-person'">
            <circle cy="-12" r="17" />
            <path d="M-29 32C-29 3 29 3 29 32Q29 35 26 35H-26Q-29 35-29 32" />
          </g>
          <g :id="id + '-portrait'">
            <rect
              x="-40"
              y="-52"
              width="80"
              height="104"
              rx="12"
              fill="color-mix(in srgb, currentColor 25%, var(--bg-workspace))"
            />
            <use :href="'#' + id + '-person'" fill="currentColor" opacity=".6" transform="scale(.8)" />
          </g>
        </defs>
        <ellipse cx="144" cy="89" rx="143" ry="78" :fill="paint('dots')" opacity=".2" />
        <ellipse cx="144" cy="172" rx="88" ry="7" fill="currentColor" opacity=".09" />
        <g transform="translate(144 92)">
          <use :href="'#' + id + '-portrait'" transform="translate(-59 6) rotate(-15)" />
          <use :href="'#' + id + '-portrait'" transform="translate(59 6) rotate(15)" />
          <rect x="-52" y="-66" width="104" height="132" rx="14" :fill="paint('card')" />
          <g fill="var(--color-white)" transform="translate(0 -11)">
            <use :href="'#' + id + '-person'" />
            <path d="M-26-10V-13a26 26 0 0 1 52 0v3" fill="none" stroke="var(--color-white)" stroke-width="4" />
            <rect x="-30" y="-15" width="9" height="17" rx="4" />
            <rect x="21" y="-15" width="9" height="17" rx="4" />
          </g>
          <path
            d="M-28 42v4m8-8v12m8-17v22m8-14v6m8-12v18m8-23v28m8-19v10m8-8v6"
            stroke="var(--color-white)"
            stroke-linecap="round"
            stroke-width="4"
          />
        </g>
      </template>
      <template v-else>
        <defs>
          <linearGradient :id="id + '-inside'" x2="0" y2="1">
            <stop stop-color="currentColor" stop-opacity=".32" />
            <stop offset="1" stop-color="currentColor" stop-opacity=".12" />
          </linearGradient>
          <linearGradient :id="id + '-front'" x2="0" y2="1">
            <stop stop-color="color-mix(in srgb, currentColor 10%, var(--bg-workspace))" />
            <stop offset="1" stop-color="color-mix(in srgb, currentColor 21%, var(--bg-workspace))" />
          </linearGradient>
        </defs>
        <ellipse cx="144" cy="166" rx="110" ry="10" fill="currentColor" opacity=".08" />
        <!-- 虚线框和静音轨只标出缺失内容的位置。 -->
        <g fill="none" stroke="currentColor" stroke-linecap="round">
          <rect x="94" y="20" width="100" height="54" rx="10" stroke-width="2.5" stroke-dasharray="6 7" opacity=".46" />
          <path d="M114 47h60" stroke-width="3" stroke-dasharray="1 7.5" opacity=".5" />
          <path d="M71 47l-10-6m5 22H53m164-16 10-6m-5 22h13" stroke-width="3" opacity=".26" />
        </g>
        <g stroke="currentColor" stroke-width="2" stroke-opacity=".32" stroke-linejoin="round">
          <path d="M60 120l26-31q3-4 10-4h96q7 0 10 4l26 31" :fill="paint('inside')" />
          <path d="M94 86v19m100-19v19" fill="none" stroke-opacity=".18" />
          <path d="M74 120l20-15h100l20 15" fill="var(--bg-workspace)" stroke-opacity=".18" />
          <path
            d="M60 120h49q5 0 7 5l3 6q2 4 8 4h34q6 0 8-4l3-6q2-5 7-5h49v34q0 11-11 11H71q-11 0-11-11Z"
            :fill="paint('front')"
          />
        </g>
      </template>
    </svg>
    <strong class="sound-empty__title">{{ props.title }}</strong>
    <p v-if="props.description" class="sound-empty__description">{{ props.description }}</p>
    <slot />
  </div>
</template>

<script setup lang="ts">
/**
 * 音频内容为空时的提示，默认插槽放置当前场景的操作。
 */
interface Props {
  /**
   * 默认显示空托盘，角色管理使用人物卡片。
   */
  illustration?: 'tray' | 'characters';
  /** 空状态标题 */
  title: string;
  /** 补充说明 */
  description?: string;
  /** 插画主色，支持 CSS 颜色和主题变量 */
  color?: string;
  /** 插画宽度，单位为像素 */
  size?: number;
}

const props = withDefaults(defineProps<Props>(), {
  illustration: 'tray',
  size: 260,
});

/**
 * 同一页面的多幅插画独立引用各自的渐变和图形。
 */
const id = useId();

const paint = (name: string) => `url(#${id}-${name})`;
</script>

<style lang="scss" scoped>
.sound-empty {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 8px;
  text-align: center;

  &__art {
    color: var(--text-muted);
    max-width: 100%;
    height: auto;

    &--characters {
      margin-bottom: 8px;
      --shade: color-mix(in srgb, currentColor 68%, var(--color-black));
      color: var(--color-primary);
    }
  }

  &__title {
    color: var(--text-muted);
    font-size: var(--font-size-md);
    font-weight: 400;
  }

  &__description {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--font-size-base);
  }
}
</style>
