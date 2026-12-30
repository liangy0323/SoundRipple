# TypeScript 编码规范

全仓统一锁定 **TypeScript `6.0.3`（strict 模式）**。

## 类型标注原则

**能推断的不标注，不能推断的必须标注。**

- 为空数组、初始值为 `null` 的状态、复杂泛型及公共导出函数的返回值显式标注类型。
- 原始值字面量、`ref(false)`、`computed(...)` 等可准确推断时省略冗余标注。
- 严禁新增 `any`。不确定外部数据一律使用 `unknown` 并做类型收窄。

## 类型导入与函数风格

- 在开启 `verbatimModuleSyntax: true` 的包（如 `apps/renderer`）中，类型导入一律使用 `import type`。
- 函数定义统一优先使用箭头函数，命名导出为主。`default export` 仅限 Vue 组件与构建配置入口。
- barrel 导出目录通过 `index.ts` 聚合，使用 `export * from './modules/xxx'`。

## 不使用 `enum`

一律使用字面量联合类型代替 `enum`（零运行时、推断更准确、与 JSON 天然兼容）。

```ts
/**
 * 桌面外观模式，light 为浅色，dark 为深色。
 */
export type ThemeMode = 'light' | 'dark';
```

如需映射文案或配置，配合 `Record<UnionType, T>` 常量定义。

## `type` 与 `interface` 分工

- `type` 用于字面量联合类型、元组、映射/工具类型，以及跨进程协议联合体。
- `interface` 用于清晰的对象形状与可扩展契约（如 `WindowAPI`、组件私有 `Props` / `Emits`）。

## 类型集中管理

- 跨进程共享类型集中维护在 `packages/shared/src/types/modules/*.ts`，并通过 `packages/shared/src/types/index.ts` barrel 导出。
- 单应用私有业务类型集中维护在对应应用的 `src/types/modules/*.ts`。不把跨模块复用的类型散落在业务文件中。
- 渲染端业务源码中只有组件私有的 `interface Props` 和 `interface Emits` 留在对应的 Vue 组件内部。其他命名类型统一在 `apps/renderer/src/types/modules/` 声明，经 `src/types/index.ts` 导出。
- 环境变量、全局宿主扩展和静态资源模块（如 `*.glsl`）维护在各应用自身的 `env.d.ts` 中。渲染端使用 `apps/renderer/env.d.ts`，使用内联 `import('…')` 类型引用以保留全局声明文件语义，自动生成的声明由构建插件维护。
