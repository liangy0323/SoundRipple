import { relative, resolve, sep } from 'node:path';
import { defineConfig, mergeRsbuildConfig } from '@rsbuild/core';
import type { RsbuildConfig, RsbuildPlugin } from '@rsbuild/core';

import { getBaseConfig } from './rsbuild.base.config';

/**
 * 通过 Rsbuild 的编译结果报告就绪状态，启动脚本据此决定是否启动 Electron。
 */
export default defineConfig(() => {
  const port = Number(process.env.RENDERER_DEV_PORT ?? '3188');
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('RENDERER_DEV_PORT must be an integer between 1 and 65535');
  }

  const isCompact = process.env.SOUNDRIPPLE_DEV_CONSOLE === 'compact';
  let isRendererReady = false;
  const devConfig: RsbuildConfig = {
    logLevel: isCompact ? 'warn' : 'info',
    plugins: [
      {
        name: 'soundripple:renderer-ready',
        setup(api) {
          api.onBeforeDevCompile(() => {
            isRendererReady = false;
          });
          api.onAfterDevCompile(({ stats }) => {
            isRendererReady = !stats.hasErrors();
          });
          // 直接读取编译器的变更集及耗时，避免依赖 Rsbuild 人类可读日志的格式。
          if (isCompact) {
            api.onAfterEnvironmentCompile(({ isFirstCompile, stats, time }) => {
              if (isFirstCompile || !stats || stats.hasErrors()) return;
              const { modifiedFiles, removedFiles } = stats.compilation.compiler;
              const files = [...(modifiedFiles ?? []), ...(removedFiles ?? [])];
              const first = files[0];
              const name = first ? relative(resolve('src'), first).split(sep).join('/') : 'renderer';
              const summary = files.length > 1 ? `${name} (+${files.length - 1})` : name;
              process.stdout.write(`[soundripple:hmr] ${Math.round(time)} ${summary}\n`);
            });
          }
        },
      } satisfies RsbuildPlugin,
    ],
    server: {
      port,
      strictPort: true,
      printUrls: !isCompact,
      compress: false,
      open: false,
      setup({ action, server }) {
        if (action !== 'dev') return;

        // 在 SPA 回退和资源中间件前响应，避免将普通 HTML 或编译错误页误判为就绪。
        server.middlewares.use('/_soundripple/ready', (request, response, next) => {
          if (request.method !== 'GET') {
            next();
            return;
          }

          response.setHeader('Cache-Control', 'no-store');
          if (isRendererReady) response.setHeader('X-SoundRipple-Renderer', 'ready');
          response.statusCode = isRendererReady ? 204 : 503;
          response.end();
        });
      },
    },
    dev: {
      hmr: true,
      progressBar: !isCompact,
      lazyCompilation: false,
    },
  };

  return mergeRsbuildConfig(getBaseConfig('development'), devConfig);
});
