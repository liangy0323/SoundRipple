/** 采集链路固定为单声道 PCM。预检和实际录制共用已验证的同一条音轨。 */
export class VoiceRecorder {
  private stream?: MediaStream;
  private context?: AudioContext;
  private node?: AudioWorkletNode;
  private closed = false;
  private pcm?: Int16Array;
  private count = 0;
  private voiced = 0;

  async open(
    device: string,
    level: (volume: number, seconds: number, peak: number) => void,
    fail: (message: string) => void
  ): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('当前环境无法录音，请改用上传音频。');
    const status = await window.electronAPI?.voices.microphone();
    if (this.closed) return;
    if (status === 'denied' || status === 'restricted')
      throw new Error('系统限制了麦克风访问。请在系统隐私设置中允许 SoundRipple 录音，再重新检测。');
    const stream = await navigator.mediaDevices.getUserMedia({
      video: false,
      audio: {
        deviceId: device === 'default' ? undefined : { exact: device },
        channelCount: 1,
        autoGainControl: false,
        noiseSuppression: false,
        echoCancellation: false,
      },
    });
    if (this.closed) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.stream = stream;
    const track = stream.getAudioTracks()[0];
    if (!track || track.readyState !== 'live') throw new Error('没有可用的麦克风，请检查设备连接。');
    track.onended = () => fail('麦克风已断开或权限被撤销，请重新检测。');
    track.onmute = () => fail('麦克风输入已中断，请检查静音开关并重新检测。');
    if (track.muted || !track.enabled) throw new Error('麦克风当前没有输入，请检查静音开关。');
    const mute = await window.electronAPI?.voices.microphone({
      label: track.label,
      defaultInput: device === 'default',
    });
    if (this.closed) return;
    if (mute === 'muted') throw new Error('所选麦克风已静音，请在系统中解除静音后重新检测。');
    const context = (this.context = new AudioContext({ sampleRate: 48000 }));
    await context.audioWorklet.addModule(new URL('./capture.worklet.js', import.meta.url).href);
    if (this.closed) return;
    const node = (this.node = new AudioWorkletNode(context, 'soundripple-input'));
    node.port.onmessage = ({ data }: { data: Float32Array }) => {
      if (this.closed) return;
      let sum = 0,
        peak = 0;
      for (const value of data) {
        sum += value * value;
        peak = Math.max(peak, Math.abs(value));
        if (this.pcm && this.count < this.pcm.length)
          this.pcm[this.count++] = Math.round(Math.max(-1, Math.min(1, value)) * 32767);
      }
      const rms = Math.sqrt(sum / data.length);
      if (this.pcm && rms > 0.006) this.voiced += data.length;
      level(rms, this.count / context.sampleRate, peak);
    };
    // Worklet 不写输出通道，避免把麦克风信号回送扬声器。
    context.createMediaStreamSource(stream).connect(node).connect(context.destination);
    await context.resume();
  }

  start(): void {
    if (!this.context || this.closed || this.stream?.getAudioTracks()[0]?.readyState !== 'live')
      throw new Error('麦克风已断开，请重新检测。');
    this.pcm = new Int16Array(this.context.sampleRate * 30);
  }

  finish(): File {
    const rate = this.context?.sampleRate;
    if (!rate || !this.pcm || this.count < 2 * rate) throw new Error('录音不足 2 秒，请重新录制。');
    if (this.voiced < rate * 0.2) throw new Error('未录到足够的声音，请检查麦克风、增益和麦距。');
    const size = this.count * 2;
    const data = new ArrayBuffer(44 + size);
    const header = new DataView(data);
    const tag = (offset: number, text: string): void =>
      new Uint8Array(data).set(new TextEncoder().encode(text), offset);
    tag(0, 'RIFF');
    header.setUint32(4, size + 36, true);
    tag(8, 'WAVEfmt ');
    header.setUint32(16, 16, true);
    header.setUint16(20, 1, true);
    header.setUint16(22, 1, true);
    header.setUint32(24, rate, true);
    header.setUint32(28, rate * 2, true);
    header.setUint16(32, 2, true);
    header.setUint16(34, 16, true);
    tag(36, 'data');
    header.setUint32(40, size, true);
    new Int16Array(data, 44).set(this.pcm.subarray(0, this.count));
    return new File([data], '麦克风录音.wav', { type: 'audio/wav' });
  }

  close(): void {
    this.closed = true;
    this.node?.port.close();
    this.node?.disconnect();
    this.stream?.getTracks().forEach((track) => {
      track.onended = null;
      track.onmute = null;
      track.stop();
    });
    void this.context?.close();
    this.pcm = undefined;
  }
}
