// 악기 소리 계산은 화면과 따로 돈다 (한 음에 10ms 안팎이라 본 흐름에서 하면 곡이 바뀔 때 화면이 멈칫한다)
import { renderInstrument, type InstrumentId } from './instruments';

export interface SynthRequest {
  key: string;
  inst: InstrumentId;
  hz: number;
  rate: number;
}

const scope = self as unknown as { onmessage: ((e: MessageEvent<SynthRequest>) => void) | null; postMessage: (m: { key: string; data: Float32Array<ArrayBuffer> }, transfer: Transferable[]) => void };
scope.onmessage = (e) => {
  const { key, inst, hz, rate } = e.data;
  const data = renderInstrument(inst, hz, rate);
  scope.postMessage({ key, data }, [data.buffer]);
};
