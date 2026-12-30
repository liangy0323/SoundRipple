<template>
  <div class="studio-overview">
    <div class="studio-overview__stats">
      <div class="studio-overview__metric">
        <base-icon icon="Headphones" :size="18" />我的有声剧
        <strong>{{ props.dramaCount }}<small>部</small></strong>
      </div>
      <div class="studio-overview__metric">
        <base-icon icon="AudioLines" :size="18" />我的音色
        <strong>{{ props.voiceCount }}<small>个</small></strong>
      </div>
      <div class="studio-overview__metric">
        <base-icon icon="Clock3" :size="18" />成品时长
        <strong
          ><template v-if="minutes >= 60">{{ Math.floor(minutes / 60) }}<small>小时</small></template
          >{{ minutes % 60 }}<small>分</small></strong
        >
      </div>
    </div>

    <div class="studio-overview__activity">
      <div class="studio-overview__head">
        <strong>创作记录</strong>
        <span
          >已创作 <b>{{ days }}</b> 天</span
        >
        <label class="studio-overview__year">
          {{ year }} 年 <base-icon icon="ChevronDown" :size="14" />
          <select v-model.number="year" aria-label="创作年份">
            <option v-for="value in years" :key="value" :value="value">{{ value }} 年</option>
          </select>
        </label>
      </div>
      <div class="studio-overview__chart" :style="{ '--weeks': weeks, '--start': offset + 1 }">
        <div class="studio-overview__months">
          <span v-for="(week, index) in months" :key="index" :style="{ gridColumn: week }">{{ index + 1 }}月</span>
        </div>
        <div class="studio-overview__week"><span>周一</span><span>周三</span><span>周五</span></div>
        <div class="studio-overview__squares">
          <i
            v-for="day in calendar"
            :key="day.date"
            class="studio-overview__cell"
            :data-level="day.level"
            :title="day.date + ' · ' + day.count + ' 次编辑'"
          />
        </div>
      </div>
      <div class="studio-overview__legend">
        少 <i v-for="n in 5" :key="n" class="studio-overview__cell" :data-level="n - 1" /> 多
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useStudioStore } from '@/stores';
import type { CreationActivity, Drama } from '@/types';

/**
 * 工作室总量独立于热力图的年份选择。
 */
interface Props {
  /**
   * 当前工作台的作品。
   */
  dramas: readonly Drama[];
  /**
   * 包括暂时等待恢复附件的作品。
   */
  dramaCount: number;
  /**
   * 已有音色数量。
   */
  voiceCount: number;
  /**
   * 以自然日聚合的创作次数。
   */
  activity: CreationActivity;
}

const props = defineProps<Props>();
const studio = useStudioStore();

const thisYear = new Date().getFullYear();
const year = ref(thisYear);

const minutes = computed(() => {
  let seconds = 0;
  for (const drama of props.dramas) {
    for (const episode of drama.episodes) {
      const master = studio.masterFor(drama.id, episode.id);
      seconds += master ? master.durationMs / 1000 : (episode.duration ?? 0);
    }
  }
  return Math.floor(seconds / 60);
});

const years = computed(() =>
  Array.from(new Set([thisYear, ...Object.keys(props.activity).map((key) => Number(key.slice(0, 4)))])).sort(
    (a, b) => b - a
  )
);

// 用整天的 UTC 偏移构造日历，避免夏令时导致列错位。
const start = computed(() => Date.UTC(year.value, 0, 1));
const offset = computed(() => (new Date(start.value).getUTCDay() + 6) % 7);
const calendar = computed(() => {
  const count = (Date.UTC(year.value + 1, 0, 1) - start.value) / 86400000;
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(start.value + index * 86400000).toISOString().slice(0, 10);
    const count = props.activity[date] ?? 0;
    return { date, count, level: Math.min(4, count) };
  });
});
const days = computed(() => calendar.value.filter((day) => day.count > 0).length);
const weeks = computed(() => Math.ceil((calendar.value.length + offset.value) / 7));
const months = computed(() =>
  Array.from(
    { length: 12 },
    (_, index) => 1 + Math.floor(((Date.UTC(year.value, index, 1) - start.value) / 86400000 + offset.value) / 7)
  )
);
</script>

<style lang="scss" src="./index.scss" scoped></style>
