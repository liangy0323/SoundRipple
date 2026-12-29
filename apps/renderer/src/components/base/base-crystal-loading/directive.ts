import { render } from 'vue';
import type { ObjectDirective } from 'vue';

import BaseCrystalLoading from './index.vue';
import type { LoadingBinding } from '@/types';

const masks = new WeakMap<HTMLElement, { layer: HTMLDivElement; busy: string | null }>();

const removeMask = (host: HTMLElement): void => {
  const mask = masks.get(host);
  if (!mask) return;

  render(null, mask.layer);
  mask.layer.remove();
  if (mask.busy === null) host.removeAttribute('aria-busy');
  else host.setAttribute('aria-busy', mask.busy);
  host.removeAttribute('data-loading-host');
  masks.delete(host);
};

const syncMask = (host: HTMLElement, value: LoadingBinding): void => {
  if (!value) return removeMask(host);

  let mask = masks.get(host);
  if (!mask) {
    const layer = document.createElement('div');
    layer.className = 'loading-mask';
    layer.addEventListener('click', (event) => event.stopPropagation());
    mask = { layer, busy: host.getAttribute('aria-busy') };
    masks.set(host, mask);
    host.setAttribute('data-loading-host', getComputedStyle(host).position === 'static' ? 'relative' : '');
    host.setAttribute('aria-busy', 'true');
  }

  // 始终在独立容器内更新同一实例，阶段文案变化时保留画布与动画时间。
  if (mask.layer.parentNode !== host) host.appendChild(mask.layer);
  const options = value === true ? {} : value;
  render(
    h(BaseCrystalLoading, {
      label: options.text ?? host.getAttribute('loading-text') ?? '',
      backgroundColor: options.background ?? 'var(--loading-mask-bg)',
      canvasSize: options.size,
      animated: options.animated,
    }),
    mask.layer
  );
};

/**
 * 为可容纳子节点的区域挂载加载动画，关闭或卸载时同步释放 WebGL 资源。
 */
export const vLoading: ObjectDirective<HTMLElement, LoadingBinding> = {
  mounted: (host, binding) => syncMask(host, binding.value),
  updated: (host, binding) => syncMask(host, binding.value),
  beforeUnmount: removeMask,
};
