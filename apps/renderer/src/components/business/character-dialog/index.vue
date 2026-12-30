<template>
  <base-dialog v-model="open" :title="props.character ? '编辑角色' : '添加角色'">
    <div class="character-form">
      <label for="character-name">角色名称</label>
      <base-input id="character-name" v-model="name" autofocus clearable placeholder="输入角色名称" />
      <small v-if="duplicate">请使用与旁白及其他角色不同的称呼。</small>
      <span>角色类型</span>
      <base-segmented v-model="role" :options="roles" aria-label="角色类型" />
      <label for="character-voice">配音员</label>
      <character-voice-picker v-if="open" v-model="voiceId" :unavailable-id="unavailableId" />
      <label for="character-description">角色简介（选填）</label>
      <base-textarea id="character-description" v-model="description" placeholder="角色的身份、性格、说话习惯等" />
      <small v-if="props.candidate">保存后将关联本集中「{{ props.candidate.name }}」的台词。</small>
      <small v-else-if="!studio.isDesktop">示例作品仅在本次会话中保留。</small>
    </div>
    <template #footer>
      <base-button :disabled="studio.saving" @click="open = false">取消</base-button>
      <base-button variant="primary" :disabled="!valid" @click="handleSave">保存</base-button>
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import CharacterVoicePicker from '@/components/business/character-voice-picker/index.vue';
import { useStudioStore } from '@/stores';
import type { Drama, DramaCharacter } from '@/types';
import type { CastCandidate } from '@soundripple/shared';

const open = defineModel<boolean>({ required: true });

/**
 * 作品管理与单集选角共用一份角色资料。
 */
interface Props {
  /**
   * 当前作品。
   */
  drama: Drama;
  /**
   * 已有角色，仅编辑时传入。
   */
  character?: DramaCharacter;
  /**
   * 从本集剧本中确认的新角色。
   */
  candidate?: CastCandidate;
}

const props = defineProps<Props>();
const studio = useStudioStore();
const roles = [
  { value: 'lead', label: '主角' },
  { value: 'supporting', label: '配角' },
];
const role = ref<DramaCharacter['role']>('supporting');
const voiceId = ref('');
const name = ref('');
const description = ref('');
const unavailableId = computed(() =>
  props.character && !studio.castVoice(props.drama.id, props.character) ? props.character.voiceId : undefined
);
const duplicate = computed(
  () =>
    name.value.trim() === '旁白' ||
    props.drama.characters.some((row) => row.id !== props.character?.id && row.name === name.value.trim())
);
const valid = computed(
  () =>
    !studio.saving &&
    !duplicate.value &&
    !!name.value.trim() &&
    voiceId.value !== unavailableId.value &&
    studio.availableVoices.has(voiceId.value)
);

const handleSave = async (): Promise<void> => {
  if (!valid.value) return;
  const item: DramaCharacter = {
    id: props.character?.id || crypto.randomUUID(),
    name: name.value.trim(),
    role: role.value,
    voiceId: voiceId.value,
    description: description.value.trim(),
  };
  if (props.candidate) {
    if (await studio.linkCharacter(props.drama.id, props.candidate, item)) open.value = false;
    return;
  }
  const existing = props.drama.characters;
  const characters = props.character ? existing.map((row) => (row.id === item.id ? item : row)) : [...existing, item];
  if (await studio.updateDrama({ ...props.drama, characters, edited: '刚刚编辑' })) open.value = false;
};

watch(
  open,
  (visible) => {
    if (!visible) return;
    const item = props.character;
    role.value = item?.role ?? 'supporting';
    voiceId.value = item?.voiceId ?? '';
    name.value = item?.name ?? props.candidate?.name ?? '';
    description.value = item?.description ?? '';
  },
  { immediate: true }
);
</script>

<style lang="scss" scoped>
.character-form {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  small {
    color: var(--text-muted);
    font-size: var(--font-size-sm);
  }
}
</style>
