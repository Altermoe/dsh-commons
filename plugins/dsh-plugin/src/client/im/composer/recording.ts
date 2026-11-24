export interface VoiceRecording {
  finish: (send: boolean) => Promise<File | undefined>;
}

export function encodeVoiceWav(mono: Float32Array, sampleRate: number): ArrayBuffer {
  const length = mono.length * 2;
  const data = new ArrayBuffer(44 + length);
  const header = new DataView(data);
  const ascii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) header.setUint8(offset + i, value.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  header.setUint32(4, data.byteLength - 8, true);
  ascii(8, 'WAVEfmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true); // PCM, mono, 16 bits.
  header.setUint16(22, 1, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  ascii(36, 'data');
  header.setUint32(40, length, true);
  for (let i = 0; i < mono.length; i++) {
    const value = Math.max(-1, Math.min(1, mono[i]!));
    const sample = Math.round(value * (value < 0 ? 32768 : 32767));
    header.setInt16(44 + i * 2, sample, true);
  }
  return data;
}

// Normalize the browser-selected recording container to the audio format
// accepted by every media-enabled Commons node.
async function wavFile(recording: Blob): Promise<File> {
  const audio = new AudioContext({ sampleRate: 16_000 });
  try {
    const decoded = await audio.decodeAudioData(await recording.arrayBuffer());
    const data = encodeVoiceWav(decoded.getChannelData(0), decoded.sampleRate);
    return new File([data], 'voice-message.wav', { type: 'audio/wav' });
  } finally {
    await audio.close();
  }
}

export async function startVoiceRecording(
  signal: AbortSignal,
): Promise<VoiceRecording | undefined> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
  const release = () => stream.getTracks().forEach((track) => track.stop());
  if (signal.aborted) {
    release();
    return undefined;
  }
  try {
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const finish = () => {
      if (recorder.state !== 'inactive') recorder.stop();
      release();
    };
    const output = new Promise<Blob | undefined>((resolve) => {
      recorder.addEventListener('dataavailable', ({ data }) => chunks.push(data));
      recorder.addEventListener(
        'stop',
        () => resolve(new Blob(chunks, { type: recorder.mimeType })),
        { once: true },
      );
      recorder.addEventListener(
        'error',
        () => {
          release();
          resolve(undefined);
        },
        { once: true },
      );
    });
    recorder.start();
    signal.addEventListener('abort', finish, { once: true });
    return {
      finish: async (send) => {
        signal.removeEventListener('abort', finish);
        finish();
        if (!send || signal.aborted) return undefined;
        const recorded = await output;
        if (!recorded?.size) throw new Error('No audio was recorded');
        return wavFile(recorded);
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}
