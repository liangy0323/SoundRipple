import { createRenderer } from 'vue';

/**
 * 为音色交互测试提供最小的宿主节点，不依赖浏览器或物理录音设备。
 */
export class TestElement extends EventTarget {
  options = [];
  text = '';
  open = false;

  parent: TestElement | null = null;
  children = new Set<TestElement>();
  onClick?: () => void;
  disabled?: boolean;

  constructor(readonly tag: string) {
    super();
  }

  pause(): void {}
}

/**
 * 挂载真实 Vue 组件，只收集断言所需的文本与按钮事件。
 */
export const renderer = createRenderer<TestElement, TestElement>({
  createElement: (tag) => new TestElement(tag),
  createText: (text) => Object.assign(new TestElement('text'), { text }),
  createComment: () => new TestElement('comment'),
  setElementText: (node, text) => (node.text = text),
  setText: (node, text) => (node.text = text),
  parentNode: (node) => node.parent,
  nextSibling: (node) => {
    const siblings = [...(node.parent?.children ?? [])];
    return siblings[siblings.indexOf(node) + 1] ?? null;
  },
  patchProp: (node, key, _, value) => {
    if (key === 'onClick' || key === 'disabled') node[key] = value;
  },
  // 清单视图会切换多根节点的片段，保留锚点位置才能正确地卸载旧行。
  insert: (node, parent, anchor) => {
    node.parent?.children.delete(node);
    node.parent = parent;
    if (!anchor) parent.children.add(node);
    else {
      const children = [...parent.children];
      children.splice(children.indexOf(anchor), 0, node);
      parent.children = new Set(children);
    }
  },
  insertStaticContent: (text, parent) => {
    const node = Object.assign(new TestElement('static'), { text, parent });
    parent.children.add(node);
    return [node, node];
  },
  remove: (node) => node.parent?.children.delete(node),
});

/**
 * 按页面文案定位按钮，模拟用户操作。
 */
export const findButton = (node: TestElement, label: string): TestElement | undefined => {
  if (node.tag === 'button' && [...node.children].some((child) => child.text.trim() === label)) return node;
  for (const child of node.children) {
    const match = findButton(child, label);
    if (match) return match;
  }
};
