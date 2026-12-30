import type { RecordingDiagnostic } from '@soundripple/shared';

/** 内部错误类别负责恢复策略，独立的诊断字段只用于展示和排查。 */
export class RecordingFailure extends Error {
  constructor(
    reason: string,
    readonly diagnostic: RecordingDiagnostic
  ) {
    super(reason);
  }
}

const identifier = (value: unknown): string | undefined =>
  typeof value === 'string' && /^(?!sk-|Bearer|AKLT)[\w-]{1,128}$/i.test(value) ? value : undefined;

/**
 * 方舟错误码表 https://docs.volcengine.com/docs/ark/error-codes?lang=zh
 * 部分响应只在消息末尾带 Request ID。只提取标识，绝不转发消息、参数值或原始响应。
 */
export const responseDiagnostic = (
  action: RecordingDiagnostic['action'],
  statusCode: number,
  body: unknown,
  headerId?: unknown
): RecordingDiagnostic => {
  const data = body && typeof body === 'object' ? body : undefined;
  const error = data && 'error' in data && data.error && typeof data.error === 'object' ? data.error : undefined;
  const code = error && 'code' in error ? error.code : undefined;
  const message = error && 'message' in error ? error.message : undefined;
  const requestId =
    identifier(headerId) ??
    identifier(data && 'request_id' in data ? data.request_id : undefined) ??
    identifier(error && 'request_id' in error ? error.request_id : undefined) ??
    identifier(typeof message === 'string' ? /Request\s*ID\s*:\s*([\w-]+)\.?\s*$/i.exec(message)?.[1] : undefined);
  const diagnostic: RecordingDiagnostic = {
    action,
    kind: statusCode === 200 && !error ? 'response' : 'service',
    statusCode,
  };
  if (typeof code === 'string' && /^(?!sk-|Bearer|AKLT)[a-z][\w.-]{0,127}$/i.test(code)) diagnostic.errorCode = code;
  if (requestId) diagnostic.requestId = requestId;
  return diagnostic;
};
