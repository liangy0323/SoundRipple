<template>
  <section class="clone-studio" aria-label="音色工作区">
    <header class="clone-studio__header">
      <base-button variant="icon" icon="ChevronLeft" aria-label="返回音色库" @click="emits('close')" />
      <h2>{{ editing ? '编辑音色' : '克隆音色' }}</h2>
      <small><base-icon icon="Info" :size="14" />交互演示 · 不使用麦克风，不上传文件，不产生费用</small>
    </header>
    <div class="clone-studio__body">
      <ol v-if="!editing" class="clone-studio__steps">
        <li
          v-for="(label, index) in steps"
          :key="label"
          :aria-current="step === index ? 'step' : undefined"
          :class="{ done: step > index }"
        >
          <b
            ><base-icon v-if="step > index" icon="Check" :size="15" /><template v-else>{{ index + 1 }}</template></b
          >{{ label }}
        </li>
      </ol>
      <voice-capture v-if="step === 0" @next="acceptSample" />
      <template v-else>
        <div v-if="!editing" class="clone-studio__sample">
          <base-icon icon="AudioLines" :size="20" />
          <strong>{{ sample?.name || '麦克风录制 · 演示' }}</strong>
          <small>{{ duration.toFixed(2) }} 秒</small>
          <audio
            ref="audio"
            v-if="url"
            :src="url"
            controls
            aria-label="原声回放"
            @play="playing = true"
            @pause="playing = false"
          />
          <base-button v-else size="sm" :icon="playing ? 'Square' : 'Play'" @click="toggleDemo">{{
            playing ? '停止演示' : '原声回放（无声）'
          }}</base-button>
        </div>
        <template v-if="step === 1">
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
            <span v-if="failed" role="alert" class="base-field-error"
              >注册失败示例，请检查录音或重新采集。未创建云端文件。</span
            >
          </template>
          <footer>
            <base-select
              v-if="!editing"
              v-model="result"
              :disabled="registering"
              aria-label="模拟注册结果"
              :options="results"
            />
            <base-button :disabled="registering" @click="editing ? emits('close') : restart()">{{
              editing ? '取消' : '重新采集'
            }}</base-button>
            <base-button v-if="editing" variant="primary" :disabled="!name.trim() || loadingAvatar" @click="save"
              >保存修改</base-button
            >
            <base-button
              v-else
              variant="primary"
              :loading="registering"
              :disabled="!authorized || !name.trim() || loadingAvatar"
              @click="register"
              >{{ registering ? '模拟注册中…' : '注册音色' }}</base-button
            >
          </footer>
        </template>
        <voice-trial
          v-else
          :name="name.trim()"
          :avatar="avatar"
          :playing-original="playing"
          @restart="restart"
          @save="save"
          @play="stopOriginal"
        />
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import VoiceCapture from '../voice-capture/index.vue';
import VoiceAvatar from '@/components/business/voice-avatar/index.vue';
import VoiceTrial from '../voice-trial/index.vue';
import { useObjectUrl } from '@/composables';
import { VOICE_AGES, VOICE_GENDERS } from '@/constants';
import type { Voice } from '@/types';

/**
 * 演示条目只编辑资料，不能通过编辑跳过新建流程。
 */
interface Props {
  /**
   * 新建时留空。
   */
  voice?: Voice;
}

const props = defineProps<Props>();

/**
 * 会话内操作。
 */
interface Emits {
  /**
   * 退出工作区。
   */
  close: [];
  /**
   * 仅更新演示列表。
   */
  save: [voice: Voice];
}

const emits = defineEmits<Emits>();
const steps = ['采集声音', '创建音色', '试听验收'];
const results = [
  { value: 'active', label: '演示 · 注册就绪' },
  { value: 'failed', label: '演示 · 注册失败' },
];
const ageOptions = [{ value: '', label: '年龄（选填）' }, ...VOICE_AGES];
const genderOptions = [{ value: '', label: '性别（选填）' }, ...VOICE_GENDERS];
const editing = !!props.voice;
const step = ref(editing ? 1 : 0);
const sample = shallowRef<File>();
const duration = ref(0);
const url = useObjectUrl(() => sample.value);
const picker = useTemplateRef<HTMLInputElement>('picker');
const name = ref(props.voice?.name ?? '');
const age = ref(props.voice?.age ?? '');
const gender = ref(props.voice?.gender ?? '');
const style = ref(props.voice?.style ?? '');
const avatar = ref(props.voice?.avatar);
const avatarError = ref('');
const loadingAvatar = ref(false);
const authorized = ref(false);
const result = ref('active');
const registering = ref(false);
const failed = ref(false);
const playing = ref(false);
let timer: number | undefined;
let playback: number | undefined;

const pauseDemo = (): void => {
  window.clearTimeout(playback);
  playing.value = false;
};

const audio = useTemplateRef<HTMLAudioElement>('audio');

const stopOriginal = (): void => {
  audio.value?.pause();
  pauseDemo();
};

const toggleDemo = (): void => {
  if (playing.value) return pauseDemo();
  playing.value = true;
  playback = window.setTimeout(pauseDemo, duration.value * 1000);
};

const acceptSample = (file: File | undefined, seconds: number): void => {
  sample.value = file;
  duration.value = seconds;
  if (!name.value && file) name.value = file.name.replace(/\.[^.]+$/, '').slice(0, 30);
  step.value = 1;
};

const restart = (): void => {
  stopOriginal();
  sample.value = undefined;
  authorized.value = false;
  failed.value = false;
  result.value = 'active';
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

watch(result, () => {
  failed.value = false;
});

const register = (): void => {
  stopOriginal();
  registering.value = true;
  failed.value = false;
  timer = window.setTimeout(() => {
    registering.value = false;
    failed.value = result.value === 'failed';
    if (!failed.value) step.value = 2;
  }, 900);
};

const save = (): void => {
  if (!name.value.trim() || (!editing && (step.value !== 2 || !authorized.value))) return;
  emits('save', {
    id: props.voice?.id ?? crypto.randomUUID(),
    source: 'clone',
    preview: true,
    name: name.value.trim(),
    age: age.value,
    gender: gender.value,
    avatar: avatar.value,
    style: style.value.trim() || '未填写风格描述',
    sample: props.voice?.sample ?? sample.value,
  });
  emits('close');
};

onBeforeUnmount(() => {
  window.clearTimeout(timer);
  stopOriginal();
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
