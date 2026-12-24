// 음원 파일 자리: data/audio.json·data/music.json에 file을 적으면 public/audio/에서 불러와 합성음 대신 쓴다.
// 파일이 없거나 읽지 못하면 null로 남아 합성음이 계속 쓰인다.

export class AudioFiles {
  private readonly buffers = new Map<string, AudioBuffer | null>();

  constructor(private readonly ctx: AudioContext) {}

  load(file: string): void {
    if (this.buffers.has(file)) return;
    this.buffers.set(file, null);
    void fetch(`${import.meta.env.BASE_URL}audio/${file}`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status}`))))
      .then((b) => this.ctx.decodeAudioData(b))
      .then((b) => this.buffers.set(file, b))
      .catch((e: unknown) => console.warn(`소리 파일을 읽지 못해 합성음을 쓴다: ${file}`, e));
  }

  get(file: string | undefined): AudioBuffer | null {
    return (file && this.buffers.get(file)) || null;
  }
}
