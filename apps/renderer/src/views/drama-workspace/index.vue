<template>
  <section class="page page-drama-workspace" aria-label="作品工作区">
    <template v-if="drama">
      <header class="page-drama-workspace__header">
        <button
          class="page-drama-workspace__back"
          type="button"
          aria-label="返回有声剧列表"
          @click="router.push({ name: 'dramas' })"
        >
          <base-icon icon="ChevronLeft" :size="18" />有声剧
        </button>
        <base-button v-if="active === 0 && hasContent" variant="primary" icon="Plus" @click="openWork('single', drama)">
          添加单集
        </base-button>
        <base-button
          v-if="active === 1 && drama.characters.length"
          variant="primary"
          icon="Plus"
          @click="handleCharacter()"
          >添加角色</base-button
        >
      </header>

      <drama-hero :drama="drama" @edit="openWork('new', drama)" @open="handleOpenEpisode" />

      <div class="page-drama-workspace__bar">
        <div class="page-drama-workspace__tabs" role="tablist" aria-label="作品管理">
          <button
            v-for="(label, index) in tabs"
            :id="panelId + '-' + index"
            :key="label"
            class="page-drama-workspace__tab"
            type="button"
            role="tab"
            :aria-controls="panelId"
            :aria-selected="active === index"
            :tabindex="active === index ? 0 : -1"
            @click="active = index"
            @keydown.left.prevent="handleTabKey"
            @keydown.right.prevent="handleTabKey"
          >
            {{ label }}
          </button>
        </div>
        <div v-if="active === 0 && drama.episodes.length" class="page-drama-workspace__tools">
          <base-input
            v-model="keyword"
            icon="Search"
            clearable
            aria-label="搜索集数或标题"
            placeholder="搜索集数或标题"
          />
          <base-select v-model="order" :options="orders" aria-label="剧集排序" />
        </div>
      </div>

      <div
        :id="panelId"
        class="page__body page-drama-workspace__panel"
        role="tabpanel"
        :aria-labelledby="panelId + '-' + active"
      >
        <template v-if="active === 0">
          <base-scrollbar v-if="!hasContent">
            <div class="page-drama-workspace__start">
              <h2>从第一集开始创作</h2>
              <creation-entries in-drama @choose="handleEntry" />
            </div>
          </base-scrollbar>
          <template v-else>
            <button
              v-if="drama.manuscript"
              type="button"
              class="page-drama-workspace__manuscript"
              @click="router.push({ name: 'chapter-review', params: { dramaId: drama.id } })"
            >
              <base-icon icon="FileText" :size="20" />
              <strong>整本原稿</strong>
              <span>{{ drama.manuscript.confirmed ? '已生成剧集' : '待确认章节' }}</span>
              {{ drama.manuscript.confirmed ? '查看原稿' : '继续确认章节' }}<base-icon icon="ChevronRight" />
            </button>
            <episode-list
              v-if="drama.episodes.length"
              :drama="drama"
              :keyword="keyword"
              :descending="order === 'desc'"
              @reset="keyword = ''"
              @open="handleOpenEpisode"
            />
          </template>
        </template>

        <base-scrollbar v-else-if="drama.characters.length">
          <div class="page-drama-workspace__cast">
            <button
              v-for="item in sortedCharacters"
              :key="item.id"
              class="character-card"
              type="button"
              @click="handleCharacter(item)"
            >
              <span class="character-card__avatar" aria-hidden="true">{{ Array.from(item.name)[0] }}</span>
              <span class="character-card__info">
                <span class="character-card__heading">
                  <strong :title="item.name">{{ item.name }}</strong>
                  <base-badge v-if="item.role === 'lead'" class="character-card__lead">主角</base-badge>
                  <base-badge v-else>配角</base-badge>
                </span>
                <span class="character-card__voice">
                  <base-icon icon="AudioLines" :size="14" />
                  <span>{{ availableVoices.get(item.voiceId)?.name ?? '音色不可用，请重新选择' }}</span>
                </span>
              </span>
              <base-icon icon="TextPen" />
            </button>
          </div>
        </base-scrollbar>
        <sound-empty
          v-else
          class="page__empty"
          illustration="characters"
          title="还没有角色"
          description="为角色取个名字，再从「我的音色」中选择配音。"
        >
          <base-button class="page-drama-workspace__add" variant="primary" icon="Plus" @click="handleCharacter()">
            添加角色
          </base-button>
        </sound-empty>
      </div>

      <base-dialog v-model="showCharacter" :title="characterId ? '编辑角色' : '添加角色'">
        <div class="page-drama-workspace__form">
          <label for="character-name">角色名称</label>
          <base-input id="character-name" v-model="name" autofocus clearable placeholder="输入角色名称" />
          <small v-if="duplicate">请使用与旁白及其他角色不同的称呼。</small>
          <span>角色类型</span>
          <base-segmented v-model="characterRole" :options="characterRoles" aria-label="角色类型" />
          <label for="character-voice">配音员</label>
          <character-voice-picker v-model="voiceId" />
          <label for="character-description">角色简介（选填）</label>
          <base-textarea id="character-description" v-model="description" placeholder="角色的身份、性格、说话习惯等" />
          <small v-if="!studio.isLocal(drama.id)">示例作品仅在本次会话中保留。</small>
        </div>
        <template #footer>
          <base-button @click="showCharacter = false">取消</base-button>
          <base-button variant="primary" :disabled="!canSaveCharacter" @click="handleSaveCharacter">保存</base-button>
        </template>
      </base-dialog>
    </template>
    <sound-empty v-else class="page__body" title="找不到该作品">
      <base-button variant="ghost" @click="router.replace({ name: 'dramas' })">查看全部作品</base-button>
    </sound-empty>
  </section>
</template>

<script setup lang="ts">
import SoundEmpty from '@/components/business/sound-empty/index.vue';
import CreationEntries from '@/components/business/creation-entries/index.vue';
import CharacterVoicePicker from '@/components/business/character-voice-picker/index.vue';
import DramaHero from './components/drama-hero/index.vue';
import EpisodeList from './components/episode-list/index.vue';
import { useStudioStore } from '@/stores';
import type { CreationMode, DramaCharacter } from '@/types';

const route = useRoute();
const router = useRouter();
const studio = useStudioStore();
const { dramas, availableVoices } = storeToRefs(studio);
const { openWork, updateDrama } = studio;

const tabs = ['剧集管理', '角色管理'];
const characterRoles = [
  { value: 'lead', label: '主角' },
  { value: 'supporting', label: '配角' },
];
const orders = [
  { value: 'asc', label: '集数正序' },
  { value: 'desc', label: '集数倒序' },
];
const keyword = ref('');
const order = ref('asc');
const panelId = useId();
const active = ref(0);
const showCharacter = ref(false);
const characterId = ref('');
const characterRole = ref<DramaCharacter['role']>('supporting');
const voiceId = ref('');
const name = ref('');
const description = ref('');

const drama = computed(() => dramas.value.find((item) => item.id === route.params.dramaId));
const hasContent = computed(() => !!drama.value?.episodes.length || !!drama.value?.manuscript);
const duplicate = computed(
  () =>
    name.value.trim() === '旁白' ||
    drama.value?.characters.some((row) => row.id !== characterId.value && row.name === name.value.trim())
);
const canSaveCharacter = computed(
  () => !duplicate.value && !!name.value.trim() && availableVoices.value.has(voiceId.value)
);
const sortedCharacters = computed(() => {
  const characters = drama.value?.characters ?? [];
  return [...characters].sort((a, b) => Number(b.role === 'lead') - Number(a.role === 'lead'));
});

const handleTabKey = (): void => {
  active.value = active.value === 0 ? 1 : 0;
  document.getElementById(panelId + '-' + active.value)?.focus();
};

const handleOpenEpisode = (episodeId: string): void => {
  if (!drama.value) return;
  void router.push({
    name: 'episode',
    params: { dramaId: drama.value.id, episodeId },
    query: { from: 'drama' },
  });
};

const handleEntry = (entry: Exclude<CreationMode, 'new'>): void => {
  if (drama.value) openWork(entry, drama.value);
};

const handleCharacter = (item?: DramaCharacter): void => {
  characterId.value = item?.id ?? '';
  characterRole.value = item?.role ?? 'supporting';
  voiceId.value = item?.voiceId ?? '';
  name.value = item?.name ?? '';
  description.value = item?.description ?? '';
  showCharacter.value = true;
};

const handleSaveCharacter = async (): Promise<void> => {
  const item = drama.value;
  if (!item || !canSaveCharacter.value) return;
  const role: DramaCharacter = {
    id: characterId.value || crypto.randomUUID(),
    name: name.value.trim(),
    role: characterRole.value,
    voiceId: voiceId.value,
    description: description.value.trim(),
  };
  const roles = item.characters;
  const characters = characterId.value ? roles.map((item) => (item.id === role.id ? role : item)) : [...roles, role];
  if (!(await updateDrama({ ...item, characters, edited: '刚刚编辑' }))) return;
  showCharacter.value = false;
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
