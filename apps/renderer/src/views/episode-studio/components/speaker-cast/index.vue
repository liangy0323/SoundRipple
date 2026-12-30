<template>
  <base-scrollbar>
    <div class="speaker-cast" :inert="props.checking || studio.saving">
      <div class="speaker-cast__head">
        <span>换声会同步到本剧其他集。点击头像试听。</span>
        <base-button icon="Plus" size="sm" @click="handleAdd()">添加角色</base-button>
      </div>
      <div v-for="item in candidates" :key="item.name" class="speaker-cast__row speaker-cast__row--new">
        <span class="speaker-cast__icon"><base-icon icon="UsersRound" :size="20" /></span>
        <div class="speaker-cast__info">
          <div class="speaker-cast__title">
            <strong>{{ item.name }}</strong>
            <small>待关联 · {{ item.count }} 句</small>
          </div>
          <small :title="item.text">{{ item.text }}</small>
        </div>
        <base-select
          v-if="options.length"
          model-value=""
          class="speaker-cast__select"
          :aria-label="'为' + item.name + '关联已有角色'"
          placeholder="关联已有角色"
          :options="options"
          @update:model-value="handleLink(item, $event)"
        />
        <base-button size="sm" @click="handleAdd(item)">新建角色</base-button>
      </div>

      <template v-for="group in groups" :key="group.label">
        <button
          v-if="group.hidden && group.rows.length"
          class="speaker-cast__expander"
          type="button"
          :aria-expanded="expanded"
          @click="expanded = !expanded"
        >
          <base-icon :icon="expanded ? 'ChevronDown' : 'ChevronRight'" :size="14" />
          {{ group.label }}（{{ group.rows.length }}）
        </button>
        <template v-if="!group.hidden || expanded">
          <div v-for="{ role, voice, summary } in group.rows" :key="role.id" class="speaker-cast__row">
            <voice-preview-avatar class="speaker-cast__avatar" :voice="voice" :label="role.name" />
            <div class="speaker-cast__info">
              <strong>{{ role.name }}</strong>
              <small v-if="summary">{{ summary }}</small>
            </div>
            <div class="speaker-cast__info">
              <template v-if="voice">
                <strong>{{ voice.name }}</strong>
                <small
                  >{{ voice.source === 'clone' ? '克隆音色' : '系统音色'
                  }}{{ voice.hasSample === false ? ' · 暂无试听' : '' }}</small
                >
              </template>
              <span v-else-if="role.voiceId" class="speaker-cast__warning">音色已失效</span>
              <small v-else>未选择音色</small>
            </div>
            <base-button size="sm" aria-haspopup="dialog" @click="handlePick(role)">{{
              voice ? '更换音色' : role.voiceId ? '重新选择' : '选择音色'
            }}</base-button>
          </div>
        </template>
        <p v-if="!group.hidden && unresolved">还有 {{ unresolved }} 句待确认，可在台词校对时核对说话人和分句。</p>
      </template>
    </div>
  </base-scrollbar>
  <voice-preview-player />
  <voice-picker-dialog
    v-model:open="pickerOpen"
    :title="target ? '为「' + target.name + '」选择音色' : undefined"
    :model-value="target?.voiceId ?? ''"
    :unavailable-id="target && !studio.castVoice(props.drama.id, target) ? target.voiceId : undefined"
    @update:model-value="handleVoice"
  />
  <character-dialog v-model="open" :drama="props.drama" :candidate="candidate" />
</template>

<script setup lang="ts">
import CharacterDialog from '@/components/business/character-dialog/index.vue';
import VoicePickerDialog from '@/components/business/character-voice-picker/voice-picker-dialog.vue';
import VoicePreviewAvatar from '@/components/business/character-voice-picker/voice-preview-avatar.vue';
import VoicePreviewPlayer from '@/components/business/character-voice-picker/voice-preview-player.vue';
import { useVoicePreview } from '@/composables';
import { useStudioStore } from '@/stores';
import { lineKinds, narrator } from '@/utils';
import type { Drama, ScriptLine, StudioSpeaker } from '@/types';
import type { CastCandidate } from '@soundripple/shared';

/**
 * 作品选角表与本集台词。
 */
interface Props {
  /**
   * 选声所属作品。
   */
  drama: Drama;
  /**
   * 关联候选只作用于这一集。
   */
  episodeId: string;
  /**
   * 旁白和人物。
   */
  speakers: StudioSpeaker[];
  /**
   * 本集所有台词。
   */
  lines: readonly ScriptLine[];
  /**
   * 核验角色绑定期间暂缓换声。
   */
  checking: boolean;
}

const props = defineProps<Props>();
const { stop } = useVoicePreview();
const studio = useStudioStore();
const open = ref(false);
const pickerOpen = ref(false);
const expanded = ref(false);
const target = shallowRef<StudioSpeaker>();
const candidate = shallowRef<CastCandidate>();
const options = computed(() => props.drama.characters.map((item) => ({ value: item.id, label: item.name })));

const candidates = computed(() => {
  const rows = new Map<string, CastCandidate & { count: number; text: string }>();
  for (const { speaker, candidate: name, candidateRev, text } of props.lines) {
    if (speaker || !name || !candidateRev) continue;
    const item = rows.get(name);
    if (item) item.count++;
    else rows.set(name, { episodeId: props.episodeId, scriptRev: candidateRev, name, count: 1, text });
  }
  return [...rows.values()];
});

const unresolved = computed(
  () => props.lines.filter((line) => !line.candidateRev && (line.issue || !line.speaker)).length
);

// 同一人物的对白、心声使用同一绑定。未出场者只供查阅或提前选声。
const groups = computed(() => {
  const counts = new Map<string, Map<string, number>>();
  for (const { speaker, kind } of props.lines) {
    if (!speaker) continue;
    const kinds = counts.get(speaker) ?? new Map<string, number>();
    const label = kind ? lineKinds[kind] : '';
    kinds.set(label, (kinds.get(label) ?? 0) + 1);
    counts.set(speaker, kinds);
  }
  const rows = props.speakers.map((role) => ({
    role,
    voice: studio.castVoice(props.drama.id, role),
    summary: Array.from(counts.get(role.id) ?? [], ([label, total]) => label + ' ' + total + ' 句').join(' · '),
  }));
  return [
    { label: '本集出场', hidden: false, rows: rows.filter((row) => row.summary) },
    { label: '本集未出场', hidden: true, rows: rows.filter((row) => !row.summary) },
  ];
});

const handlePick = (role: StudioSpeaker): void => {
  stop();
  target.value = role;
  pickerOpen.value = true;
};

const handleVoice = async (id: string): Promise<void> => {
  const role = target.value;
  if (!role || role.voiceId === id || !studio.availableVoices.has(id)) return;
  const next: Drama = { ...props.drama, edited: '刚刚编辑' };
  if (role.id === narrator) next.narratorVoiceId = id;
  else next.characters = next.characters.map((item) => (item.id === role.id ? { ...item, voiceId: id } : item));
  if (await studio.updateDrama(next)) await studio.checkBindings(next.id);
};

const reference = ({ episodeId, scriptRev, name }: CastCandidate): CastCandidate => ({ episodeId, scriptRev, name });

const handleLink = (item: CastCandidate, id: string): void => {
  stop();
  void studio.linkCharacter(props.drama.id, reference(item), id);
};

const handleAdd = (item?: CastCandidate): void => {
  stop();
  candidate.value = item && reference(item);
  open.value = true;
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
