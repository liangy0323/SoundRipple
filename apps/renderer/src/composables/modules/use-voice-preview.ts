import type { InjectionKey } from 'vue';
import type { Voice, VoiceWaveSource } from '@/types';

// 作品选角、角色表单与音色弹窗可能同时挂载。仅保留正在试听的停止操作，不共享选中值。
let stopActive: (() => void) | undefined;

const createPreview = () => {
  const current = shallowRef<{ voice: Voice; key: symbol }>();
  const wave = shallowRef<VoiceWaveSource>();

  const stop = (): void => {
    current.value = undefined;
    wave.value = undefined;
    if (stopActive === stop) stopActive = undefined;
  };

  const play = (voice: Voice, key: symbol): void => {
    stopActive?.();
    current.value = { voice, key };
    stopActive = stop;
  };

  onScopeDispose(stop);
  return { current, wave, play, stop };
};

const PREVIEW: InjectionKey<ReturnType<typeof createPreview>> = Symbol();

/**
 * 每个选角区域只挂载一条播放器。切换角色时即使复用同一音色，也从头回放并独立显示声纹。
 */
export const useVoicePreview = (): ReturnType<typeof createPreview> => {
  const state = createPreview();
  provide(PREVIEW, state);
  return state;
};

/**
 * 头像与播放条共用最近一层选角区域的试听状态，关闭弹窗时不恢复之前的试听。
 */
export const useVoicePreviewControls = (): ReturnType<typeof createPreview> => {
  const state = inject(PREVIEW);
  if (!state) throw new Error('请在选角区域初始化音色试听。');
  return state;
};
