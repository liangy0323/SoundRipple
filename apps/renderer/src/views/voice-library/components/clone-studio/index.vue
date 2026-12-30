<template>
  <section class="clone-studio" aria-label="音色工作区">
    <header class="clone-studio__header">
      <base-button variant="icon" icon="ChevronLeft" aria-label="返回音色库" @click="emits('close')" />
      <h2>{{ editing ? '编辑音色' : '克隆音色' }}</h2>
    </header>
    <div class="clone-studio__body">
      <ol v-if="!editing" class="clone-studio__steps">
        <li
          v-for="(label, index) in steps"
          :key="label"
          :aria-current="activeStep === index ? 'step' : undefined"
          :class="{ done: activeStep > index }"
        >
          <b
            ><base-icon v-if="activeStep > index" icon="Check" :size="15" /><template v-else>{{
              index + 1
            }}</template></b
          >{{ label }}
        </li>
      </ol>
      <voice-capture v-if="step === 0" @next="acceptSample" />
      <section v-else-if="waiting" class="clone-studio__progress">
        <base-spark-loading :size="56" label="" />
        <div role="status" aria-live="polite">
          <strong>{{ progressTitle }}</strong>
          <small>注册完成后会自动进入试听，生成试听前会征求你的确认。</small>
        </div>
        <base-button v-if="record" variant="ghost" @click="emits('library')"> 返回音色库，后台继续 </base-button>
      </section>
      <template v-else>
        <voice-player
          v-if="original && !editing"
          ref="player"
          inline
          class="clone-studio__sample"
          :voice="original"
          @play="trial?.pause()"
        />
        <span v-if="error" role="alert" class="base-field-error">{{ error }}</span>
        <section
          v-if="
            record &&
            (record.busy ||
              !record.sameAccount ||
              !['ready', 'trial', 'download', 'generating', 'saved'].includes(record.stage))
          "
          class="clone-studio__consent"
        >
          <strong>{{ record.name }}</strong>
          <template v-if="issue">
            <span role="alert">暂时无法确认注册进度</span>
            <small>{{ issue }} 重试只查询状态，无需重新上传。</small>
          </template>
          <small v-else role="status">{{ status }}</small>
          <footer>
            <base-button
              v-if="(record.sameAccount && !issue && record.stage !== 'registering') || record.stage === 'removed'"
              :disabled="registering || record.busy"
              @click="discard = true"
              >放弃并重采</base-button
            >
            <base-button
              v-if="record.stage !== 'removed' && (!record.sameAccount || issue || record.busy)"
              variant="primary"
              :loading="action === 'check' || action === 'list'"
              :disabled="registering"
              @click="check"
              >{{ issue ? '重试查询' : '核对注册状态' }}</base-button
            >
          </footer>
        </section>
        <template v-else-if="step === 1">
          <div class="clone-studio__profile" :inert="registering">
            <button class="clone-studio__avatar" type="button" aria-label="更换头像" @click="picker?.click()">
              <voice-avatar :src="avatar" />
              <small>更换头像</small>
            </button>
            <input
              ref="picker"
              hidden
              type="file"
              accept="image/png,image/jpeg,image/webp"
              aria-label="上传头像"
              @change="selectAvatar"
            />
            <div class="clone-studio__fields">
              <label for="voice-name">音色名称</label>
              <base-input v-model="name" id="voice-name" clearable maxlength="30" placeholder="例如，半间古屋 · 店主" />
              <div class="clone-studio__tags">
                <base-select v-model="age" aria-label="年龄" :options="ageOptions" />
                <base-select v-model="gender" aria-label="性别" :options="genderOptions" />
              </div>
            </div>
          </div>
          <span v-if="avatarError" role="alert" class="base-field-error">{{ avatarError }}</span>
          <label for="voice-style">风格描述</label>
          <base-textarea
            v-model="style"
            id="voice-style"
            :disabled="registering"
            :rows="2"
            maxlength="120"
            placeholder="例如，声音低沉、语调舒缓。仅用于音色分类和搜索。"
          />
          <template v-if="!editing">
            <div class="clone-studio__consent">
              <strong>长期复用</strong>
              <small>注册后，试听和跨集配音都使用同一份音色。注册不会自动生成试音。</small>
              <base-checkbox v-model="authorized" :disabled="registering"
                >我确认是本人声音或已获得配音授权，同意方舟长期保存录音，直至主动删除。</base-checkbox
              >
            </div>
          </template>
          <div v-else-if="record?.pendingLine" class="clone-studio__consent">
            <strong>新试听仍待核账</strong>
            <small>已保存上一次试听。请在方舟控制台核对新台词「{{ record.pendingLine }}」的用量。</small>
            <footer>
              <base-button :disabled="registering" @click="execute({ action: 'reconcile', id: record.id })"
                >已核对账单</base-button
              >
            </footer>
          </div>
          <footer>
            <base-button :disabled="registering" @click="editing ? emits('close') : restart()">{{
              editing ? '取消' : '重新采集'
            }}</base-button>
            <base-button
              v-if="editing"
              variant="primary"
              :disabled="!name.trim() || loadingAvatar || registering"
              @click="saveProfile"
              >保存修改</base-button
            >
            <base-button
              v-else
              variant="primary"
              :loading="registering"
              :disabled="!authorized || !name.trim() || loadingAvatar"
              @click="register"
              >{{ registering ? '正在注册…' : '注册音色' }}</base-button
            >
          </footer>
        </template>
        <voice-trial
          v-else-if="record"
          ref="trial"
          :record="record"
          :action="action"
          @play="player?.pause()"
          @restart="discard = true"
          @generate="generate"
          @save="accept"
          @download="execute({ action: 'download', id: record.id })"
          @reconcile="execute({ action: 'reconcile', id: record.id })"
        />
      </template>
    </div>
    <base-dialog v-model="discard" title="放弃当前音色？">
      确认后将清除这次采集、试听和已注册的方舟音色文件。重新采集需要再次授权。
      <template #footer>
        <base-button @click="discard = false">取消</base-button>
        <base-button variant="danger" :disabled="registering" @click="remove">确认放弃</base-button>
      </template>
    </base-dialog>
  </section>
</template>

<script setup lang="ts">
import VoiceCapture from '../voice-capture/index.vue';
import VoiceAvatar from '@/components/business/voice-avatar/index.vue';
import VoiceTrial from '../voice-trial/index.vue';
import VoicePlayer from '@/components/business/voice-player/index.vue';
import { isRegistering } from '@/composables';
import { useStudioStore } from '@/stores';
import type { CloneCommand, CloneProfile, CloneSummary } from '@soundripple/shared';
import { VOICE_AGES, VOICE_GENDERS } from '@/constants';
import type { Voice } from '@/types';

/**
 * 新建、恢复候选和修改资料共用工作区。
 */
interface Props {
  /**
   * 新建时留空。
   */
  voice?: Voice;
}

const props = defineProps<Props>();

/**
 * 工作区导航。
 */
interface Emits {
  /**
   * 退出工作区。
   */
  close: [];
  /** 注册期间返回音色库。 */
  library: [];
  /** 音色已入库，返回克隆列表。 */
  saved: [name: string];
}

const emits = defineEmits<Emits>();
const steps = ['采集声音', '创建音色', '试听与保存'];

const ageOptions = [{ value: '', label: '年龄（选填）' }, ...VOICE_AGES];
const genderOptions = [{ value: '', label: '性别（选填）' }, ...VOICE_GENDERS];
const studio = useStudioStore();
const record = shallowRef<CloneSummary | undefined>(props.voice?.clone);
const editing = computed(() => record.value?.stage === 'saved');
const step = ref(editing.value ? 1 : record.value ? 2 : 0);
const sample = shallowRef<File>();
const error = ref('');
const discard = ref(false);
const player = useTemplateRef<InstanceType<typeof VoicePlayer>>('player');
const trial = useTemplateRef<InstanceType<typeof VoiceTrial>>('trial');
const original = computed<Voice | undefined>(() =>
  sample.value
    ? {
        id: 'original',
        name: '原声回放',
        source: 'clone',
        age: '',
        gender: '',
        style: '',
        sample: sample.value,
        avatar: avatar.value,
      }
    : undefined
);
const picker = useTemplateRef<HTMLInputElement>('picker');
const name = ref(props.voice?.name ?? '');
const age = ref(props.voice?.age ?? '');
const gender = ref(props.voice?.gender ?? '');
const style = ref(props.voice?.style ?? '');
const avatar = ref(props.voice?.avatar);
const avatarError = ref('');
const loadingAvatar = ref(false);
const authorized = ref(false);
const action = ref<CloneCommand['action']>();
const registering = computed(() => !!action.value);
const issue = computed(() => record.value && studio.registrationIssues.get(record.value.id));
const waiting = computed(
  () =>
    action.value === 'register' ||
    (record.value && isRegistering(record.value) && (!issue.value || action.value === 'check'))
);
const activeStep = computed(() => (waiting.value || issue.value || record.value?.stage === 'failed' ? 1 : step.value));
const progressTitle = computed(() => {
  const item = record.value;
  if (!item || item.busy) return '正在提交录音…';
  if (item.stage === 'registering') return '正在确认注册结果…';
  return '正在注册「' + item.name + '」';
});
let disposed = false;

const status = computed(() => {
  const item = record.value;
  if (!item) return '';
  if (item.busy) return '正在处理，请稍后刷新。';
  if (!item.sameAccount) return '语音服务凭据已更换，请使用原方舟项目核对后继续。';
  switch (item.stage) {
    case 'failed':
      return '注册失败，请检查参考录音或重新采集。';
    case 'deleting':
      return '云端待清理，请重试删除。';
    case 'removed':
      return '云端已删除，等待清理本地记录。';
    default:
      return '';
  }
});

const acceptSample = (file?: File): void => {
  if (!file) return;
  sample.value = file;
  if (!name.value) name.value = file.name.replace(/\.[^.]+$/, '').slice(0, 30);
  step.value = 1;
};

const restart = (): void => {
  player.value?.pause();
  trial.value?.pause();
  sample.value = undefined;
  authorized.value = false;
  record.value = undefined;
  error.value = '';
  step.value = 0;
};

const selectAvatar = async (): Promise<void> => {
  const file = picker.value?.files?.[0];
  if (!file || loadingAvatar.value) return;
  if (picker.value) picker.value.value = '';
  loadingAvatar.value = true;
  avatarError.value = '';
  try {
    const image = await createImageBitmap(file);
    const size = Math.min(image.width, image.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 160;
    canvas
      .getContext('2d')
      ?.drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 160, 160);
    image.close();
    avatar.value = canvas.toDataURL('image/webp');
  } catch {
    avatarError.value = '无法读取头像，请重新选择图片。';
  } finally {
    loadingAvatar.value = false;
  }
};

const details = (): CloneProfile => ({
  name: name.value.trim(),
  age: age.value,
  gender: gender.value,
  style: style.value.trim(),
  avatar: avatar.value,
});

const execute = async (command: CloneCommand): Promise<void> => {
  if (registering.value) return;
  action.value = command.action;
  error.value = '';
  player.value?.pause();
  trial.value?.pause();
  const result = await studio.cloneAction(command);
  action.value = undefined;
  if (disposed) return;
  const item = result.items.find((v) => v.id === (result.id ?? record.value?.id));
  if (item) {
    record.value = item;
    step.value = item.stage === 'saved' ? 1 : 2;
  }
  error.value = item && isRegistering(item) ? '' : (result.error ?? '');
  if (!error.value && ['edit', 'accept', 'remove'].includes(command.action)) {
    if (command.action === 'accept' && item) emits('saved', item.name);
    else if (command.action === 'remove' && !props.voice) restart();
    else emits('close');
  }
};

const register = async (): Promise<void> => {
  const file = sample.value;
  if (!file || !authorized.value || !name.value.trim() || registering.value) return;
  try {
    const bytes = await file.arrayBuffer();
    if (sample.value !== file || !authorized.value || disposed) return;
    await execute({
      action: 'register',
      profile: details(),
      consent: true,
      sample: { bytes, type: /\.mp3$/i.test(file.name) ? 'audio/mpeg' : 'audio/wav' },
    });
  } catch {
    error.value = '无法读取录音，请重新采集。';
  }
};

const check = (): void => {
  if (record.value) void execute(record.value.busy ? { action: 'list' } : { action: 'check', id: record.value.id });
};

const generate = (line: string): void => {
  if (record.value) void execute({ action: 'generate', id: record.value.id, line, confirmed: true });
};

const accept = (line: string, trialRevision?: number): void => {
  if (record.value) void execute({ action: 'accept', id: record.value.id, line, trialRevision, confirmed: true });
};

const saveProfile = (): void => {
  if (record.value) void execute({ action: 'edit', id: record.value.id, profile: details() });
};

const remove = (): void => {
  discard.value = false;
  if (record.value) void execute({ action: 'remove', id: record.value.id, confirmed: true });
};

// 新建路由没有音色参数，首次提交后也按候选标识接收后台进度。
watch(
  () => record.value && studio.voices.find((voice) => voice.id === record.value?.id)?.clone,
  (item) => {
    const current = record.value;
    if (!item || !current || registering.value || item.id !== current.id) return;
    if (
      item.busy === current.busy &&
      item.sameAccount === current.sameAccount &&
      item.stage === current.stage &&
      item.pendingLine === current.pendingLine &&
      item.trialRevision === current.trialRevision
    )
      return;
    record.value = item;
    step.value = item.stage === 'saved' ? 1 : 2;
    error.value = '';
  }
);

onMounted(async () => {
  if (!record.value || editing.value || record.value.stage === 'removed') return;
  try {
    const file = await window.electronAPI!.voices.media(record.value.id, 'source');
    if (!disposed) sample.value = new File([file.bytes], '原声', { type: file.type });
  } catch {
    error.value = '无法读取原声，请检查工作目录。';
  }
});

onBeforeUnmount(() => {
  disposed = true;
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
