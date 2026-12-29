import { defineConfig, mergeRsbuildConfig } from '@rsbuild/core';
import type { RsbuildConfig } from '@rsbuild/core';
import { getBaseConfig } from './rsbuild.base.config';

/**
 * 桌面生产包从本地文件加载，样式资源路径相对于输出的 css 目录解析。
 */
export default defineConfig(() => {
  const prodConfig: RsbuildConfig = {
    splitChunks: {
      preset: 'none',
      chunks: 'all',
    },
    tools: {
      cssExtract: {
        loaderOptions: {
          publicPath: '../',
        },
        pluginOptions: {
          ignoreOrder: true,
        },
      },
    },
    output: {
      polyfill: 'off',
    },
  };

  return mergeRsbuildConfig(getBaseConfig('production'), prodConfig);
});
