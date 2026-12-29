<template>
  <div class="sound-empty">
    <svg
      class="sound-empty__art"
      :style="{ color: props.color ?? 'var(--color-primary)' }"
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
          <radialGradient :id="id + '-shadow'">
            <stop stop-color="currentColor" stop-opacity=".22" />
            <stop offset="1" stop-color="currentColor" stop-opacity="0" />
          </radialGradient>
          <linearGradient :id="id + '-band'" x2="0" y2="1">
            <stop stop-color="var(--glint)" />
            <stop offset=".24" stop-color="var(--light)" />
            <stop offset=".68" stop-color="currentColor" />
            <stop offset="1" stop-color="var(--shade)" />
          </linearGradient>
          <linearGradient :id="id + '-shell'" x1=".2" x2=".75" y2="1">
            <stop stop-color="var(--glint)" />
            <stop offset=".38" stop-color="var(--light)" />
            <stop offset=".76" stop-color="currentColor" />
            <stop offset="1" stop-color="var(--shade)" />
          </linearGradient>
          <linearGradient :id="id + '-pad'" x2="1" y2=".18">
            <stop stop-color="var(--ink)" />
            <stop offset=".26" stop-color="var(--shade)" />
            <stop offset=".54" stop-color="currentColor" />
            <stop offset="1" stop-color="var(--ink)" />
          </linearGradient>
          <linearGradient :id="id + '-wave'">
            <stop stop-color="currentColor" stop-opacity="0" />
            <stop offset=".24" stop-color="currentColor" />
            <stop offset=".36" stop-color="currentColor" stop-opacity="0" />
            <stop offset=".64" stop-color="currentColor" stop-opacity="0" />
            <stop offset=".76" stop-color="currentColor" />
            <stop offset="1" stop-color="currentColor" stop-opacity="0" />
          </linearGradient>
          <path :id="id + '-star'" d="M0-10Q1-1 9 0Q1 1 0 10Q-1 1-9 0Q-1-1 0-10" />
          <g :id="id + '-ear'">
            <rect x="-12" y="-46" width="13" height="28" rx="4" :fill="paint('pad')" />
            <rect x="-22" y="-25" width="37" height="52" rx="18" :fill="paint('shell')" />
            <path d="M-19 1v-9q0-9 8-12" fill="none" stroke="var(--glint)" stroke-width="2" stroke-linecap="round" />
            <rect x="-7" y="-31" width="25" height="64" rx="12" :fill="paint('pad')" />
            <rect x="5" y="-29" width="16" height="59" rx="8" :fill="paint('shell')" />
            <ellipse cx="16" cy="1" rx="5" ry="22" :fill="paint('pad')" />
            <path d="M-3-20Q-3-28 5-28" stroke="var(--light)" fill="none" stroke-linecap="round" />
          </g>
        </defs>

        <ellipse cx="144" cy="173" rx="84" ry="9" :fill="paint('shadow')" />
        <ellipse cx="144" cy="94" rx="136" ry="94" :fill="paint('shadow')" opacity=".38" />
        <g :stroke="paint('wave')" fill="none" opacity=".24">
          <path d="M0 103C34 103 44 61 81 84S148 147 195 108S243 80 288 110" />
          <path d="M0 103C44 120 59 54 111 94S177 139 216 101S253 106 288 110" />
          <path d="M0 103C39 135 68 63 109 103S191 129 222 107S254 122 288 110" />
        </g>
        <g fill="currentColor">
          <use :href="'#' + id + '-star'" transform="translate(51 55) scale(.78)" />
          <use :href="'#' + id + '-star'" transform="translate(231 50) scale(1.13)" />
          <use :href="'#' + id + '-star'" transform="translate(247 133) scale(.56)" />
          <circle cx="31" cy="118" r="3" opacity=".35" />
          <circle cx="72" cy="32" r="2" opacity=".5" />
          <circle cx="255" cy="72" r="2.5" opacity=".4" />
        </g>

        <g fill="none" stroke-linecap="round">
          <path d="M75 96a69 69 0 0 1 138 0" stroke="var(--shade)" stroke-width="14" />
          <path d="M72 92a72 72 0 0 1 144 0" :stroke="paint('band')" stroke-width="14" />
          <path d="M79 54a74 74 0 0 1 112-22" stroke="var(--color-white)" stroke-width="2" opacity=".7" />
          <path
            d="M107 101v4m7-11v18m7-24v30m7-20v10m8-25v40m8-48v56m8-38v20m8-27v34m7-24v14m7-17v20m7-12v4"
            :stroke="paint('band')"
            stroke-width="4"
          />
        </g>
        <use :href="'#' + id + '-ear'" transform="translate(85 125) rotate(-16)" />
        <use :href="'#' + id + '-ear'" transform="translate(203 125) scale(-1 1) rotate(-16)" />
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
   * 保留音频页的耳机插画，角色管理使用人物卡片。
   */
  illustration?: 'headphones' | 'characters';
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
  illustration: 'headphones',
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
    --glint: color-mix(in srgb, currentColor 28%, var(--color-white));
    --light: color-mix(in srgb, currentColor 64%, var(--color-white));
    --shade: color-mix(in srgb, currentColor 68%, var(--color-black));
    --ink: color-mix(in srgb, currentColor 38%, var(--color-black));
    max-width: 100%;
    height: auto;
    margin-bottom: 8px;
  }

  &__title {
    color: var(--text-primary);
    font-size: var(--font-size-lg);
    font-weight: 600;
  }

  &__description {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--font-size-base);
  }
}
</style>
