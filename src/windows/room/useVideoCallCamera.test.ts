import { afterEach, expect, it, vi } from 'vitest';
import { useVideoCallCamera } from './useVideoCallCamera';
import * as api from '../../shared/api/backend';

// Exercise a single mounted instance with controlled media and transport.
// Actual React mount / WebView rendering is separately smoke-tested.
vi.mock('react', () => ({
  useCallback: <T>(fn: T) => fn, useEffect: () => {}, useRef: <T>(v: T) => ({current:v}),
  useState: <T>(v: T) => [v, vi.fn()],
}));
vi.mock('../../shared/i18n', () => ({t: (key: string) => key}));
vi.mock('../../shared/api/backend', () => ({
  closeVideoCallCamera: vi.fn(async () => {}), getVideoCallState: vi.fn(),
  pollVideoCallCamera: vi.fn(), observeVideoCallFrame: vi.fn(), submitVideoCallCameraFrame: vi.fn(),
}));
function fixture() {
  vi.useFakeTimers(); vi.clearAllMocks();
  const track = {stop: vi.fn(), addEventListener: vi.fn()};
  const media = {active:true, getTracks: () => [track], getVideoTracks: () => [track]};
  const getUserMedia = vi.fn(async () => media);
  vi.stubGlobal('navigator', {mediaDevices:{ getUserMedia }});
  vi.stubGlobal('document', {createElement: () => ({
    getContext: () => ({drawImage: vi.fn()}), toDataURL: () => 'data:image/jpeg;base64,fake',
  })});
  const camera = useVideoCallCamera();
  const video = {play: async () => {}, readyState:2, videoWidth:640, videoHeight:360};
  camera.videoRef.current = video as unknown as HTMLVideoElement;
  return {camera, track, video, getUserMedia};
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('serves on-demand with periodic route off, only after explicit open and video readiness', async () => {
  const {camera,video,getUserMedia,track} = fixture();
  vi.mocked(api.getVideoCallState).mockResolvedValue({effective:false, blocking_reason:'off'});
  vi.mocked(api.pollVideoCallCamera).mockResolvedValue({request:{request_id:'r',ttl_seconds:5}});
  expect(getUserMedia).not.toHaveBeenCalled(); expect(camera.chatContext()).toBeUndefined();
  video.readyState = 0; await camera.start();
  expect(api.pollVideoCallCamera).not.toHaveBeenCalled();
  video.readyState = 2; await vi.advanceTimersByTimeAsync(1000);
  expect(api.submitVideoCallCameraFrame).toHaveBeenCalledExactlyOnceWith('r','fake');
  expect(api.observeVideoCallFrame).not.toHaveBeenCalled();
  const context = camera.chatContext(); expect(context?.active()).toBe(true);
  camera.stop(); await vi.advanceTimersByTimeAsync(8000);
  expect(context?.active()).toBe(false); expect(track.stop).toHaveBeenCalledOnce();
  expect(api.pollVideoCallCamera).toHaveBeenCalledOnce(); expect(camera.chatContext()).toBeUndefined();
});

it('failed send keeps the receipt; acknowledging an older turn cannot discard a new receipt', async () => {
  const {camera} = fixture();
  vi.mocked(api.getVideoCallState).mockResolvedValue({effective:true,blocking_reason:''});
  vi.mocked(api.pollVideoCallCamera).mockResolvedValue({request:null});
  vi.mocked(api.observeVideoCallFrame).mockResolvedValueOnce({status:'ready',observation_id:'first'})
    .mockResolvedValue({status:'ready',observation_id:'second'});
  await camera.start(); await vi.advanceTimersByTimeAsync(0);
  const pending = camera.chatContext();
  expect(camera.chatContext()?.observationId).toBe('first');
  expect(camera.chatContext()?.observationId).toBe('first');
  await vi.advanceTimersByTimeAsync(4000); pending?.acknowledge();
  expect(camera.chatContext()?.observationId).toBe('second');
  camera.chatContext()?.acknowledge(); expect(camera.chatContext()?.observationId).toBeUndefined();
  camera.stop();
});
