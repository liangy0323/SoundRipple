import type { RecordingDiagnostic } from '@soundripple/shared';

// 按方舟错误码表优先解释具体子码，未知码只根据 HTTP 状态提示，不猜测审核结论。
// https://docs.volcengine.com/docs/ark/error-codes?lang=zh
const messages = new Map<string, string>([
  ['SpeechContentNotSpecifiedByPrompt', '方舟未识别到完整台词，请检查本段录制文本。'],
  ['SensitiveContentDetected', '方舟提示输入文本可能含敏感信息，请核对本段台词。'],
  ['SensitiveContentDetected.SevereViolation', '方舟提示输入文本可能涉及严重违规，请核对本段台词。'],
  ['SensitiveContentDetected.Violence', '方舟提示本段文本可能涉及暴力内容，请核对台词。'],
  ['InputTextSensitiveContentDetected', '输入文本未通过方舟内容审核，请核对本段台词。'],
  ['InputTextRiskDetection', '输入文本触发内容安全策略，请核对本段台词。'],
  ['InputAudioSensitiveContentDetected', '参考音频未通过方舟内容审核，请核对本段音色。'],
  ['OutputAudioSensitiveContentDetected', '生成的音频未通过方舟内容审核。'],
  ['OutputTextSensitiveContentDetected', '生成的文本未通过方舟内容审核。'],
  ['OutputTextRiskDetection', '生成的文本触发内容安全策略。'],
  ['InputTextSensitiveContentDetected.PolicyViolation', '方舟提示输入文本可能涉及版权限制。'],
  ['InputAudioSensitiveContentDetected.PolicyViolation', '方舟提示参考音频可能涉及版权限制。'],
  ['OutputAudioSensitiveContentDetected.PolicyViolation', '方舟提示生成的音频可能涉及版权限制。'],
  ['ContentSecurityDetectionError', '方舟内容检测服务出错，未取得审核结论。'],
  ['MissingParameter', '录制请求缺少必要参数，请核对请求配置。'],
  ['InvalidParameter', '录制参数无效，请核对本段文本、参考音色和模型配置。'],
  ['InvalidParameter.UnsupportedParameter', '当前模型不支持某项录制参数。'],
  ['InvalidParameter.TaskTypeMismatch', '参考素材的用途与生成任务类型不匹配。'],
  ['InvalidArgumentError', '录制请求参数不符合方舟接口要求。'],
  ['AuthenticationError', '方舟身份验证失败，请检查语音服务密钥。'],
  ['InvalidAccountStatus', '方舟账号状态异常，请检查账号。'],
  ['AccessDenied', '当前账号无权使用所请求的资源，请检查方舟项目权限。'],
  ['AccountOverdueError', '方舟账号欠费，请核对账户余额。'],
  ['OperationDenied.ServiceOverdue', '方舟服务因欠费停用，请核对账户余额。'],
  ['OperationDenied.InvalidState', '方舟资源当前不可用，请核对参考文件和服务状态。'],
  ['InvalidEndpointOrModel.NotFound', '方舟找不到指定模型或接入点，或当前账号无权访问。'],
  ['InvalidEndpoint.ClosedEndpoint', '方舟推理接入点已关闭或暂不可用。'],
  ['ModelNotOpen', '当前账号尚未开通所选方舟模型。'],
  ['SetLimitExceeded', '已达到方舟模型或接入点设置的用量上限。'],
  ['QuotaExceeded', '方舟配额已达上限，请核对可用额度和排队任务。'],
  ['AccountQuotaExceeded', '方舟账号可用额度不足。'],
  ['ModelAccountConcurrentRequestsLimitExceeded', '已达到方舟模型的并发请求上限。'],
  ['RateLimitExceeded.EndpointRPMExceeded', '接入点每分钟请求数已达上限，请降低调用频率。'],
  ['RateLimitExceeded.EndpointTPMExceeded', '接入点每分钟用量已达上限。'],
  ['ModelAccountRpmRateLimitExceeded', '模型每分钟请求数已达上限，请降低调用频率。'],
  ['ModelAccountTpmRateLimitExceeded', '模型每分钟用量已达上限。'],
  ['ModelAccountTpdRateLimitExceeded', '模型当日用量已达上限。'],
  ['AccountRateLimitExceeded', '方舟账号请求过于频繁，请降低调用频率。'],
  ['RequestBurstTooFast', '请求量增长过快，触发方舟限流。'],
  ['ServerOverloaded', '方舟服务繁忙，暂时无法接收更多请求。'],
  ['InternalServiceError', '方舟服务内部出错。'],
  ['ServiceConnectionRefused', '方舟上游服务拒绝连接。'],
  ['NoAvailableService', '方舟当前没有可用的服务实例。'],
  ['ModelLoading', '方舟模型仍在加载。'],
  ['RequestTimeout', '方舟处理请求超时。'],
  ['RequestCanceled', '请求在返回结果前被取消。'],
]);

/** 制作台与任务中心使用同一份中文解释，服务端消息不直接展示。 */
export const recordingError = (diagnostic: RecordingDiagnostic): string => {
  const { kind, action, statusCode, errorCode } = diagnostic;
  const download = action === 'download';
  if (kind === 'timeout') return download ? '音频下载超时。' : '等待方舟返回录制结果超时。';
  if (kind === 'network') return '网络连接异常，请检查网络和代理。';
  if (kind === 'interrupted') return '录制服务进程中断，未取得完整结果。';
  if (kind === 'encryption') return '本机无法加密保存方舟回执，请检查系统安全存储。';
  if (kind === 'response')
    return download ? '下载内容不是有效的 WAV 音频。' : '方舟返回的录制回执格式异常或缺少必要字段。';
  if (download) return statusCode === 410 ? '音频下载链接已失效。' : '音频下载服务返回错误。';
  if (errorCode) {
    const message = messages.get(errorCode) ?? messages.get(errorCode.split('.')[0]);
    if (message) return message;
  }
  switch (statusCode) {
    case 400:
      return '方舟未接受录制请求，请核对请求参数。';
    case 401:
      return '方舟身份验证失败，请检查语音服务密钥。';
    case 403:
      return '方舟拒绝访问，请核对账号状态和权限。';
    case 404:
      return '未找到请求的方舟资源，请核对模型和参考音色。';
    case 408:
    case 504:
      return '方舟或网关响应超时。';
    case 429:
      return '方舟请求受限，请核对调用频率和配额。';
    default:
      return statusCode && statusCode >= 500 ? '方舟服务或网关异常。' : '方舟返回录制错误，请按错误码或请求 ID 排查。';
  }
};
