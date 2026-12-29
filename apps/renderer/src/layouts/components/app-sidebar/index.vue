<template>
  <aside
    id="app-sidebar"
    class="app-sidebar"
    :class="{ 'app-sidebar--collapsed': props.isCollapsed }"
    aria-label="侧栏"
  >
    <div class="app-sidebar__head">
      <button type="button" class="app-sidebar__brand" aria-label="回到工作台" @click="router.push({ name: 'home' })">
        <img
          class="app-sidebar__logo"
          :src="soundRippleLogo"
          :alt="props.isCollapsed ? 'SoundRipple' : ''"
          draggable="false"
        />
        <transition name="sidebar-label">
          <span v-if="!props.isCollapsed" class="app-sidebar__brand-name">SoundRipple</span>
        </transition>
      </button>
    </div>

    <slot>
      <nav class="app-sidebar__scroll" aria-label="工作台导航">
        <div class="app-sidebar__menu" :style="{ '--current': currentIndex }">
          <template v-for="(item, index) in menu" :key="item.id">
            <h2 v-if="index === 1" class="app-sidebar__workshop" :aria-hidden="props.isCollapsed">
              <span class="app-sidebar__label">创作工坊</span>
            </h2>
            <button
              type="button"
              class="app-sidebar__item"
              :aria-label="item.label"
              :title="props.isCollapsed ? item.label : undefined"
              :aria-current="currentIndex === index ? 'page' : undefined"
              @click="router.push({ name: item.id })"
            >
              <base-icon :icon="item.icon" :size="19" class="app-sidebar__icon" />
              <span class="app-sidebar__label">{{ item.label }}</span>
            </button>
          </template>
        </div>

        <section
          v-if="props.recentEpisodes?.length"
          class="app-sidebar__recent"
          :inert="props.isCollapsed"
          aria-label="最近编辑"
        >
          <button
            type="button"
            class="app-sidebar__toggle"
            :aria-expanded="isRecentVisible"
            :aria-controls="listId"
            @click="isRecentVisible = !isRecentVisible"
          >
            最近编辑
            <base-icon icon="ChevronDown" :size="14" />
          </button>
          <div :id="listId" class="app-sidebar__list" :inert="!isRecentVisible">
            <div>
              <button
                v-for="episode in props.recentEpisodes"
                :key="episode.id"
                type="button"
                class="app-sidebar__episode"
                :title="episode.dramaTitle + ' · ' + episode.episodeTitle"
                :aria-current="isCurrentEpisode(episode) ? 'page' : undefined"
                @click="router.push({ name: 'episode', params: { dramaId: episode.dramaId, episodeId: episode.id } })"
              >
                <novel-cover class="app-sidebar__poster" :cover="episode.cover" :title="episode.dramaTitle" />
                <span class="app-sidebar__text">
                  <span>{{ episode.dramaTitle }}</span>
                  <small>{{ episode.episodeTitle }}</small>
                </span>
              </button>
            </div>
          </div>
        </section>
      </nav>

      <footer class="app-sidebar__footer">
        <button
          class="app-sidebar__item"
          type="button"
          aria-label="设置"
          :title="props.isCollapsed ? '设置' : undefined"
          aria-haspopup="dialog"
          @click="emits('open-settings')"
        >
          <base-icon class="app-sidebar__icon" icon="Settings" :size="19" />
          <span class="app-sidebar__label">设置</span>
        </button>
      </footer>
    </slot>
  </aside>
</template>

<script setup lang="ts">
import NovelCover from '@/components/business/novel-cover/index.vue';
import type { RecentEpisode } from '@/types';
import soundRippleLogo from '@/assets/images/soundripple.svg';

/**
 * 侧栏宽度由外层布局统一控制。
 */
interface Props {
  /**
   * 收起时保留窄侧栏，工作区自动占用释放的宽度。
   */
  isCollapsed: boolean;
  /**
   * 直接进入最近编辑的单集，无历史时隐藏整组。
   */
  recentEpisodes?: readonly RecentEpisode[];
}

const props = defineProps<Props>();

/**
 * 设置作为独立弹窗打开，保留当前作品选择。
 */
interface Emits {
  /**
   * 请求打开应用设置。
   */
  'open-settings': [];
}

const emits = defineEmits<Emits>();

const route = useRoute();
const router = useRouter();

const menu = [
  { id: 'home', label: '工作台', icon: 'LayoutGrid' },
  { id: 'dramas', label: '有声剧', icon: 'Headphones' },
  { id: 'voices', label: '我的音色', icon: 'AudioLines' },
] as const;

const listId = useId();
const isRecentVisible = ref(true);

const isCurrentEpisode = (episode: RecentEpisode): boolean =>
  route.params.dramaId === episode.dramaId && route.params.episodeId === episode.id;

// 当前单集在侧栏可见时，仅高亮该单集。
const currentIndex = computed(() => {
  if (!props.isCollapsed && isRecentVisible.value && props.recentEpisodes?.some(isCurrentEpisode)) return -1;
  return menu.findIndex((item) => item.id === route.meta.sidebar);
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
