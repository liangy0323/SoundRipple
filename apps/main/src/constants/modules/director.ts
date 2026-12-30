/**
 * 仅缺少角色关联的疑问可以在选角后消除，其他疑问必须交给台词校对。
 */
export const UNLINKED_CHARACTER = '请确认角色并关联到本剧';

/** 编导子进程、工作区和开发日志只接收这些固定分类，禁止透传模型返回内容。 */
export const DIRECTOR_ERRORS = new Set([
  'DIRECTOR_CONFIG',
  'DIRECTOR_CHANGED',
  'DIRECTOR_NETWORK',
  'DIRECTOR_AUTH',
  'DIRECTOR_TIMEOUT',
  'DIRECTOR_RATE',
  'DIRECTOR_LIMIT',
  'DIRECTOR_RESPONSE',
  'DIRECTOR_FORMAT',
  'DIRECTOR_COVERAGE',
  'DIRECTOR_INTERRUPTED',
]);
