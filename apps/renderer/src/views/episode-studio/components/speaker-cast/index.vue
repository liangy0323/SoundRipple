<template>
  <base-scrollbar>
    <div class="speaker-cast">
      <div class="speaker-cast__head">
        <span>沿用本剧选角，换声将同步到其他剧集。仅需为出场角色选声。</span>
        <base-button icon="Plus" size="sm" @click="handleAdd">添加角色</base-button>
      </div>
      <div v-for="role in props.speakers" :key="role.id" class="speaker-cast__row">
        <voice-avatar class="speaker-cast__avatar" :src="availableVoices.get(role.voiceId)?.avatar" />
        <div class="speaker-cast__name">
          <strong>{{ role.name }}</strong>
          <small>{{ counts.get(role.id) ?? 0 }} 句</small>
        </div>
        <span class="speaker-cast__voice">
          <base-icon icon="AudioLines" />
          {{ availableVoices.get(role.voiceId)?.name ?? '未选择音色' }}
        </span>
        <base-button size="sm" aria-haspopup="dialog" @click="handlePick(role)">{{
          availableVoices.has(role.voiceId) ? '更换音色' : '选择音色'
        }}</base-button>
      </div>
      <p v-if="counts.has('')">还有 {{ counts.get('') }} 句未确定说话人，可在台词校对时指定。</p>
    </div>
    <voice-picker-dialog
      v-model:open="pickerOpen"
      :title="target ? '为「' + target.name + '」选择音色' : undefined"
      :model-value="target?.voiceId ?? ''"
      @update:model-value="handleVoice"
    />
    <base-dialog v-model="open" title="添加角色">
      <div class="speaker-cast__form">
        <label for="studio-name">角色名称</label>
        <base-input id="studio-name" v-model="name" maxlength="32" placeholder="输入角色名称" autofocus />
        <small v-if="duplicate">本剧已有同名角色，请使用不同称呼。</small>
        <base-segmented v-model="kind" :options="kinds" aria-label="角色类型" />
        <label for="character-voice">配音音色</label>
        <character-voice-picker v-model="voiceId" />
      </div>
      <template #footer>
        <base-button @click="open = false">取消</base-button>
        <base-button variant="primary" :disabled="!valid" @click="handleSave">保存</base-button>
      </template>
    </base-dialog>
  </base-scrollbar>
</template>

<script setup lang="ts">
import CharacterVoicePicker from '@/components/business/character-voice-picker/index.vue';
import VoicePickerDialog from '@/components/business/character-voice-picker/voice-picker-dialog.vue';
import VoiceAvatar from '@/components/business/voice-avatar/index.vue';
import { useStudioStore } from '@/stores';
import type { Drama, ScriptLine, StudioSpeaker } from '@/types';
import { narrator } from '@/utils';

/**
 * 作品选角表与本集的台词计数。
 */
interface Props {
  /**
   * 保存换声的作品。
   */
  drama: Drama;
  /**
   * 旁白和人物。
   */
  speakers: StudioSpeaker[];
  /**
   * 本集所有台词。
   */
  lines: readonly ScriptLine[];
}

const props = defineProps<Props>();
const studio = useStudioStore();
const { availableVoices } = storeToRefs(studio);
const kinds = [
  { value: 'lead', label: '主角' },
  { value: 'supporting', label: '配角' },
];
const open = ref(false);
const pickerOpen = ref(false);
const target = shallowRef<StudioSpeaker>();
const voiceId = ref('');
const name = ref('');
const kind = ref('supporting');

const counts = computed(() => {
  const result = new Map<string, number>();
  for (const { speaker } of props.lines) result.set(speaker, (result.get(speaker) ?? 0) + 1);
  return result;
});
const duplicate = computed(() => props.speakers.some((role) => role.name === name.value.trim()));
const valid = computed(() => !!name.value.trim() && !duplicate.value && availableVoices.value.has(voiceId.value));

const handlePick = (role: StudioSpeaker): void => {
  target.value = role;
  pickerOpen.value = true;
};

const handleVoice = (id: string): void => {
  const role = target.value;
  if (!role || role.voiceId === id || !availableVoices.value.has(id)) return;
  const next: Drama = { ...props.drama, edited: '刚刚编辑' };
  if (role.id === narrator) next.narratorVoiceId = id;
  else next.characters = next.characters.map((item) => (item.id === role.id ? { ...item, voiceId: id } : item));
  void studio.updateDrama(next);
};

const handleAdd = (): void => {
  voiceId.value = '';
  name.value = '';
  kind.value = 'supporting';
  open.value = true;
};

const handleSave = async (): Promise<void> => {
  if (!valid.value) return;
  const next: Drama = { ...props.drama, edited: '刚刚编辑' };
  next.characters = [
    ...next.characters,
    {
      id: crypto.randomUUID(),
      name: name.value.trim(),
      voiceId: voiceId.value,
      role: kind.value === 'lead' ? 'lead' : 'supporting',
      description: '',
    },
  ];
  if (!(await studio.updateDrama(next))) return;
  open.value = false;
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
