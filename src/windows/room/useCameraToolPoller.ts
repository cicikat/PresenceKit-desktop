import { withCameraPoll } from './cameraSampling';
import { useEffect, useRef, useState } from 'react';
import { pollVideoCallCamera, submitVideoCallCameraFrame } from '../../shared/api/backend';
import { getVisualPerceptionSettings } from '../../shared/api/visual-perception';

// 工单 A：摄像头工具与视频通话解耦。主聊天窗常驻的轻量 poller：
// 只在本地「允许角色按需看摄像头」开启时领取后端 pending 请求，
// 收到请求才临时打开摄像头截一帧回传，随即释放；不进通话房间、
// 不做周期送帧。截帧期间 capturing=true，由 AppRoot 显示可见提示。

async function captureOneFrame(): Promise<string | undefined> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 10, max: 15 } },
    audio: false,
  });
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    if (video.readyState < 2) {
      await new Promise<void>(resolve => {
        const done = () => resolve();
        video.addEventListener('loadeddata', done, { once: true });
        setTimeout(done, 1500);
      });
    }
    if (video.readyState < 2 || !video.videoWidth) return undefined;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 640 / video.videoWidth, 360 / video.videoHeight);
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.68).split(',')[1] || undefined;
  } finally {
    stream.getTracks().forEach(track => track.stop());
  }
}

export function useCameraToolPoller(suspended = false) {
  const [capturing, setCapturing] = useState(false);
  const busyRef = useRef(false);
  const suspendedRef = useRef(suspended);
  suspendedRef.current = suspended;

  useEffect(() => {
    let stopped = false;
    let enabled = false;
    const refresh = () => getVisualPerceptionSettings()
      .then(value => { enabled = value.cameraOnDemandEnabled; }).catch(() => { enabled = false; });
    void refresh();
    const settingsTimer = setInterval(refresh, 30_000);
    const allowed = async () => !stopped && !suspendedRef.current &&
      (await getVisualPerceptionSettings()).cameraOnDemandEnabled && !stopped && !suspendedRef.current;
    const pollTimer = setInterval(() => {
      if (stopped || busyRef.current || !enabled || suspendedRef.current) return;
      busyRef.current = true;
      void withCameraPoll(async () => {
        const { request } = await pollVideoCallCamera();
        if (!request || !await allowed()) return;
        setCapturing(true);
        let frame: string | undefined;
        try { frame = await captureOneFrame(); } catch { frame = undefined; }
        if (await allowed()) await submitVideoCallCameraFrame(request.request_id, frame);
      }).catch(() => { /* a failed claim expires server-side */ }).finally(() => {
        if (!stopped) setCapturing(false);
        busyRef.current = false;
      });
    }, 1_000);
    return () => {
      stopped = true;
      clearInterval(settingsTimer);
      clearInterval(pollTimer);
    };
  }, []);

  return { capturing };
}
