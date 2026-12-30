import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createRequire } from 'node:module';

const { backgroundClosePrompt, buildNativeCloseGuardCopy, isWindowCloseGuardReason, resolveWindowCloseGuard } =
  createRequire(import.meta.url)('../../dist/utils/modules/window-close-guard.js');

it('音色处理期间 Windows 关闭即提示，macOS 仅退出应用时提示，普通关窗继续后台处理', () => {
  for (const queueBusy of [false, true]) {
    assert.equal(backgroundClosePrompt('darwin', false, queueBusy, true), undefined);
    for (const [platform, quitting] of [
      ['win32', false],
      ['win32', true],
      ['darwin', true],
    ]) {
      const prompt = backgroundClosePrompt(platform, quitting, queueBusy, true);
      assert.equal(prompt.buttons[1], '等待并退出');
      assert.equal(prompt.buttons[prompt.defaultId], '最小化并继续');
      assert.equal(prompt.buttons[prompt.cancelId], '返回');
    }
  }
  assert.equal(backgroundClosePrompt('darwin', true, false, false), undefined);
  assert.equal(backgroundClosePrompt('win32', false, true, false).buttons[1], '保存进度并退出');
});

it('关闭保护只接受空闲和忙碌两种状态', () => {
  assert.equal(isWindowCloseGuardReason('none'), true);
  assert.equal(isWindowCloseGuardReason('busy'), true);
  for (const invalid of [null, false, 'tray', {}]) assert.equal(isWindowCloseGuardReason(invalid), false);
});

it('空闲或已经确认时放行，忙碌时按页面响应状态选择确认方式', () => {
  for (const ready of [true, false]) {
    assert.equal(resolveWindowCloseGuard('none', false, ready), 'allow');
    assert.equal(resolveWindowCloseGuard('busy', true, ready), 'allow');
  }
  assert.equal(resolveWindowCloseGuard('busy', false, true), 'renderer');
  assert.equal(resolveWindowCloseGuard('busy', false, false), 'native');
  const copy = buildNativeCloseGuardCopy();
  assert.equal(copy.cancelLabel, '继续等待');
  assert.equal(copy.confirmLabel, '中断并退出');
});
