import { useEffect, type MutableRefObject } from "react";
import { nativeMotionStore, pointerStore, viewportStore } from "../../../../shared/design-mod/signals";
import type { GeometryRegistry } from "../../../../shared/design-mod/geometry";

export interface NativeMainSnapshot {
  position: { x: number; y: number };
  size: { width: number; height: number };
  dpi: number;
  visible: boolean;
  focused: boolean;
  maximized: boolean;
}

export function useDesignModHostWindowSignals(
  isCovered: boolean,
  paused: boolean,
  nativeSnapshotRef: MutableRefObject<NativeMainSnapshot | null>,
) {
  useEffect(() => {
    const update = () =>
      viewportStore.update({
        width: window.innerWidth,
        height: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio || 1,
        visible: !document.hidden,
        covered: isCovered,
        paused,
      });
    update();
    window.addEventListener("resize", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.removeEventListener("resize", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [isCovered, paused]);

  useEffect(() => {
    const move = (event: PointerEvent) =>
      pointerStore.update({
        x: event.clientX,
        y: event.clientY,
        buttons: event.buttons,
        dragging: event.buttons !== 0,
      });
    const down = (event: PointerEvent) =>
      pointerStore.update({
        x: event.clientX,
        y: event.clientY,
        buttons: event.buttons || 1,
        pressed: true,
        dragging: true,
      });
    const up = (event: PointerEvent) =>
      pointerStore.update({
        x: event.clientX,
        y: event.clientY,
        buttons: event.buttons,
        pressed: false,
        dragging: false,
      });
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, []);

  useEffect(() => {
    const invalidate = () => {
      nativeSnapshotRef.current = null;
    };
    const unsubscribe = nativeMotionStore.subscribe(invalidate);
    window.addEventListener("resize", invalidate);
    return () => {
      unsubscribe();
      window.removeEventListener("resize", invalidate);
    };
  }, [nativeSnapshotRef]);
}

export function useDesignModGeometryInvalidation(geometryRef: MutableRefObject<GeometryRegistry>) {
  useEffect(() => {
    const geometry = geometryRef.current;
    const invalidate = () => geometry.markAllDirty();
    window.addEventListener("resize", invalidate);
    window.addEventListener("scroll", invalidate, true);
    return () => {
      window.removeEventListener("resize", invalidate);
      window.removeEventListener("scroll", invalidate, true);
    };
  }, [geometryRef]);
}
